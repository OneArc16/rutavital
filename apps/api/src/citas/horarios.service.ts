import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Bloqueo, GenerarAgenda, HorarioLaboral } from '@rutavital/shared';
import { MENSAJES_ADMISION, type Actor } from '../admisiones/admisiones.service.js';
import { ProfesionalesService } from '../admisiones/profesionales.service.js';
import { AuditService } from '../audit/audit.service.js';
import { Prisma, type BloqueoAgenda } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { generarIntervalos } from './cupos.js';

export const MENSAJES_HORARIO = {
  sedeConHorario: 'La sede ya tiene un horario laboral activo.',
  medicoConHorario: 'El médico ya tiene un horario particular en esta sede.',
  noEncontrado: 'Horario laboral no encontrado.',
  bloqueoNoEncontrado: 'Bloqueo no encontrado.',
} as const;

const INCLUDE = {
  bloques: { orderBy: [{ diaSemana: 'asc' }, { horaInicio: 'asc' }] },
  profesional: { select: { id: true, profesion: true, usuario: { select: { nombres: true, apellidos: true } } } },
} satisfies Prisma.HorarioLaboralInclude;

type HorarioCompleto = Prisma.HorarioLaboralGetPayload<{ include: typeof INCLUDE }>;

export function vistaHorario(h: HorarioCompleto) {
  const { bloques, profesional, ...resto } = h;
  return {
    ...resto,
    bloques: bloques.map(({ diaSemana, horaInicio, horaFin }) => ({ diaSemana, horaInicio, horaFin })),
    profesional: profesional
      ? { id: profesional.id, profesion: profesional.profesion, nombre: `${profesional.usuario.nombres} ${profesional.usuario.apellidos}` }
      : null,
  };
}

const dia = (d: Date) => d.toISOString().slice(0, 10);

/** Start of a Bogotá calendar day (UTC−5) and the start of the day after another one. */
function rango(desde: string, hasta: string) {
  return { inicio: new Date(`${desde}T05:00:00Z`), fin: new Date(Date.parse(`${hasta}T05:00:00Z`) + 24 * 60 * 60 * 1000) };
}

/**
 * Citas S7-S9: sede work schedules (sede-wide or particular), blocks, "Generar agenda"
 * (stored slots) and the slot list used to assign appointments.
 */
@Injectable()
export class HorariosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly profesionales: ProfesionalesService,
    private readonly audit: AuditService,
  ) {}

  async listar(actor: Actor) {
    const filas = await this.prisma.horarioLaboral.findMany({
      where: { sedeId: actor.sedeId, activo: true },
      include: INCLUDE,
      // The sede-wide schedule first, then the particular ones.
      orderBy: [{ profesionalId: { sort: 'asc', nulls: 'first' } }, { creadoEn: 'asc' }],
    });
    return filas.map(vistaHorario);
  }

  async crear(dto: HorarioLaboral, actor: Actor) {
    if (dto.profesionalId && !(await this.profesionales.atiendeEn(dto.profesionalId, actor.sedeId))) {
      throw new BadRequestException(MENSAJES_ADMISION.profesionalAjeno);
    }
    let h: HorarioCompleto;
    try {
      h = await this.prisma.horarioLaboral.create({
        data: {
          sedeId: actor.sedeId,
          profesionalId: dto.profesionalId ?? null,
          nombre: dto.nombre,
          creadoPorId: actor.usuarioId,
          bloques: { create: dto.bloques },
        },
        include: INCLUDE,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException(dto.profesionalId ? MENSAJES_HORARIO.medicoConHorario : MENSAJES_HORARIO.sedeConHorario);
      }
      throw error;
    }
    const vista = vistaHorario(h);
    await this.registrar('crear', 'horario_laboral', h.id, actor, { despues: vista });
    return vista;
  }

  /** The scope stays; the name changes and the blocks are replaced. Generated agendas are not touched. */
  async editar(id: string, dto: { nombre: string; bloques: HorarioLaboral['bloques'] }, actor: Actor) {
    const antes = await this.buscar(id, actor);
    const h = await this.prisma.$transaction(async (tx) => {
      await tx.horarioBloque.deleteMany({ where: { horarioId: id } });
      return tx.horarioLaboral.update({ where: { id }, data: { nombre: dto.nombre, bloques: { create: dto.bloques } }, include: INCLUDE });
    });
    const vista = vistaHorario(h);
    await this.registrar('editar', 'horario_laboral', id, actor, { antes: vistaHorario(antes), despues: vista });
    return vista;
  }

  async desactivar(id: string, actor: Actor) {
    await this.buscar(id, actor);
    const h = await this.prisma.horarioLaboral.update({ where: { id }, data: { activo: false }, include: INCLUDE });
    await this.registrar('editar', 'horario_laboral', id, actor, { antes: { activo: true }, despues: { activo: false } });
    return vistaHorario(h);
  }

  /**
   * Citas S8: for each professional of the sede (or the chosen ones) the particular
   * schedule, else the sede's, split into slots; existing or overlapping slots are skipped.
   */
  async generar(dto: GenerarAgenda, actor: Actor) {
    const disponibles = await this.profesionales.disponibles(actor.sedeId);
    const elegidos = dto.profesionalIds ?? disponibles.map((p) => p.id);
    const nombres = new Map(disponibles.map((p) => [p.id, p.nombre]));
    const horarios = await this.prisma.horarioLaboral.findMany({ where: { sedeId: actor.sedeId, activo: true }, include: { bloques: true } });
    const deSede = horarios.find((h) => h.profesionalId === null);
    const { inicio, fin } = rango(dto.desde, dto.hasta);
    const ahora = new Date();

    const generacion = await this.prisma.agendaGeneracion.create({
      data: {
        sedeId: actor.sedeId,
        desde: new Date(`${dto.desde}T00:00:00Z`),
        hasta: new Date(`${dto.hasta}T00:00:00Z`),
        duracionMinutos: dto.duracionMinutos,
        profesionales: 0,
        cupos: 0,
        creadoPorId: actor.usuarioId,
      },
    });

    const detalle: { profesionalId: string; nombre: string; horario: string | null; cupos: number; sinHorario: boolean }[] = [];
    for (const profesionalId of elegidos) {
      if (!nombres.has(profesionalId)) throw new BadRequestException(MENSAJES_ADMISION.profesionalAjeno);
      const horario = horarios.find((h) => h.profesionalId === profesionalId) ?? deSede;
      if (!horario) {
        detalle.push({ profesionalId, nombre: nombres.get(profesionalId)!, horario: null, cupos: 0, sinHorario: true });
        continue;
      }
      const bloqueos = await this.prisma.bloqueoAgenda.findMany({
        where: { profesionalId, activo: true, desde: { lt: fin }, hasta: { gt: inicio } },
        select: { desde: true, hasta: true },
      });
      const intervalos = generarIntervalos({ bloques: horario.bloques, duracionMinutos: dto.duracionMinutos, desde: dto.desde, hasta: dto.hasta, bloqueos, ahora });
      // ON CONFLICT DO NOTHING: the exclusion constraint skips slots that exist or overlap.
      const { count } = await this.prisma.withSede(actor.sedeId, (tx) =>
        tx.cupo.createMany({
          data: intervalos.map((i) => ({ sedeId: actor.sedeId, profesionalId, inicio: i.inicio, fin: i.fin, generacionId: generacion.id })),
          skipDuplicates: true,
        }),
      );
      detalle.push({ profesionalId, nombre: nombres.get(profesionalId)!, horario: horario.nombre, cupos: count, sinHorario: false });
    }

    const total = detalle.reduce((n, d) => n + d.cupos, 0);
    const final = await this.prisma.agendaGeneracion.update({
      where: { id: generacion.id },
      data: { profesionales: detalle.length, cupos: total },
    });
    await this.registrar('crear', 'agenda_generacion', generacion.id, actor, { despues: { ...dto, cupos: total } });
    return { ...this.vistaGeneracion(final), detalle };
  }

  async generaciones(actor: Actor) {
    const filas = await this.prisma.agendaGeneracion.findMany({ where: { sedeId: actor.sedeId }, orderBy: { creadoEn: 'desc' }, take: 50 });
    return filas.map((g) => this.vistaGeneracion(g));
  }

  /** Citas S9: a professional's active future slots in the active sede, with whether an appointment holds them. */
  async cupos(profesionalId: string, desde: string, hasta: string, actor: Actor) {
    const { inicio, fin } = rango(desde, hasta);
    const filas = await this.prisma.withSede(actor.sedeId, (tx) =>
      tx.cupo.findMany({
        where: { profesionalId, activo: true, inicio: { gte: inicio, lt: fin, gt: new Date() } },
        include: { citas: { where: { estado: { in: ['asignada', 'cumplida'] } }, select: { id: true } } },
        orderBy: { inicio: 'asc' },
      }),
    );
    return filas.map((c) => ({ id: c.id, inicio: c.inicio, fin: c.fin, libre: c.citas.length === 0 }));
  }

  listarBloqueos(profesionalId: string) {
    return this.prisma.bloqueoAgenda.findMany({ where: { profesionalId, activo: true }, orderBy: { desde: 'asc' } });
  }

  /** A block also disables the professional's free slots of the active sede in its period. */
  async bloquear(profesionalId: string, dto: Bloqueo, actor: Actor) {
    if (!(await this.profesionales.atiendeEn(profesionalId, actor.sedeId))) throw new BadRequestException(MENSAJES_ADMISION.profesionalAjeno);
    const desde = new Date(dto.desde);
    const hasta = new Date(dto.hasta);
    const b = await this.prisma.bloqueoAgenda.create({ data: { profesionalId, desde, hasta, motivo: dto.motivo, creadoPorId: actor.usuarioId } });
    await this.prisma.withSede(actor.sedeId, (tx) =>
      tx.cupo.updateMany({
        where: { profesionalId, activo: true, inicio: { lt: hasta }, fin: { gt: desde }, citas: { none: { estado: { in: ['asignada', 'cumplida'] } } } },
        data: { activo: false },
      }),
    );
    await this.registrar('crear', 'bloqueo_agenda', b.id, actor, { despues: b });
    return b;
  }

  async desbloquear(id: string, actor: Actor) {
    const actual: BloqueoAgenda | null = await this.prisma.bloqueoAgenda.findUnique({ where: { id } });
    if (!actual || !(await this.profesionales.atiendeEn(actual.profesionalId, actor.sedeId))) {
      throw new NotFoundException(MENSAJES_HORARIO.bloqueoNoEncontrado);
    }
    const b = await this.prisma.bloqueoAgenda.update({ where: { id }, data: { activo: false } });
    await this.registrar('editar', 'bloqueo_agenda', id, actor, { antes: { activo: true }, despues: { activo: false } });
    return b;
  }

  private vistaGeneracion(g: Prisma.AgendaGeneracionGetPayload<object>) {
    return { ...g, desde: dia(g.desde), hasta: dia(g.hasta) };
  }

  /** Work schedules of the active sede only. */
  private async buscar(id: string, actor: Actor) {
    const h = await this.prisma.horarioLaboral.findUnique({ where: { id }, include: INCLUDE });
    if (!h || h.sedeId !== actor.sedeId || !h.activo) throw new NotFoundException(MENSAJES_HORARIO.noEncontrado);
    return h;
  }

  private registrar(accion: 'crear' | 'editar', entidad: string, entidadId: string, actor: Actor, snapshot: { antes?: unknown; despues?: unknown }) {
    return this.audit.record({ accion, entidad, entidadId, usuarioId: actor.usuarioId, sedeId: actor.sedeId, ip: actor.ip, userAgent: actor.userAgent, ...snapshot });
  }
}
