import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { planificarMedico, type Bloqueo, type GenerarAgenda, type HorarioLaboral } from '@rutavital/shared';
import { MENSAJES_ADMISION, type Actor } from '../admisiones/admisiones.service.js';
import { ProfesionalesService } from '../admisiones/profesionales.service.js';
import { AuditService } from '../audit/audit.service.js';
import { Prisma, type BloqueoAgenda } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { intervalosDePlan } from './cupos.js';

/** Thrown to roll back a calculation ("Calcular agenda") after counting what it would create. */
class Simulacion extends Error {
  constructor(readonly resultado: Record<string, unknown> & { cupos: number }) {
    super('simulación');
  }
}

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
   * Citas S10-S12: for each chosen doctor, the plan of this agenda (particular schedule,
   * else the sede's; excluded dates; own minutes; customized dates) split into slots.
   * Existing or overlapping slots are skipped. With `simular` nothing is stored: the same
   * inserts run in a transaction that is rolled back, so the counts are the real ones.
   */
  async generar(dto: GenerarAgenda, actor: Actor, simular = false) {
    const disponibles = new Map((await this.profesionales.disponibles(actor.sedeId)).map((p) => [p.id, p]));
    for (const m of dto.medicos) if (!disponibles.has(m.profesionalId)) throw new BadRequestException(MENSAJES_ADMISION.profesionalAjeno);
    const horarios = await this.prisma.horarioLaboral.findMany({ where: { sedeId: actor.sedeId, activo: true }, include: { bloques: true } });
    const deSede = horarios.find((h) => h.profesionalId === null);
    const { inicio, fin } = rango(dto.desde, dto.hasta);
    const ahora = new Date();

    const planes = await Promise.all(
      dto.medicos.map(async (m) => {
        const horario = horarios.find((h) => h.profesionalId === m.profesionalId) ?? deSede;
        const bloqueos = await this.prisma.bloqueoAgenda.findMany({
          where: { profesionalId: m.profesionalId, activo: true, desde: { lt: fin }, hasta: { gt: inicio } },
          select: { desde: true, hasta: true },
        });
        const plan = planificarMedico({
          bloquesHorario: horario?.bloques ?? [],
          desde: dto.desde,
          hasta: dto.hasta,
          duracionGeneral: dto.duracionMinutos,
          fechasExcluidas: dto.fechasExcluidas,
          medico: m,
        });
        return { medico: m, horario, intervalos: intervalosDePlan(plan, bloqueos, ahora) };
      }),
    );

    const ejecutar = () =>
      this.prisma.withSede(actor.sedeId, async (tx) => {
        const generacion = await tx.agendaGeneracion.create({
          data: {
            sedeId: actor.sedeId,
            desde: new Date(`${dto.desde}T00:00:00Z`),
            hasta: new Date(`${dto.hasta}T00:00:00Z`),
            duracionMinutos: dto.duracionMinutos,
            modalidad: dto.modalidad,
            profesionales: dto.medicos.length,
            cupos: 0,
            creadoPorId: actor.usuarioId,
          },
        });
        const detalle = [];
        for (const { medico, horario, intervalos } of planes) {
          const porFecha: { fecha: string; cupos: number }[] = [];
          for (const fecha of [...new Set(intervalos.map((x) => x.fecha))]) {
            // ON CONFLICT DO NOTHING: the exclusion constraint skips slots that exist or overlap.
            const { count } = await tx.cupo.createMany({
              data: intervalos
                .filter((x) => x.fecha === fecha)
                .map((x) => ({ sedeId: actor.sedeId, profesionalId: medico.profesionalId, inicio: x.inicio, fin: x.fin, modalidad: dto.modalidad, generacionId: generacion.id })),
              skipDuplicates: true,
            });
            porFecha.push({ fecha, cupos: count });
          }
          detalle.push({
            profesionalId: medico.profesionalId,
            nombre: disponibles.get(medico.profesionalId)!.nombre,
            horario: horario?.nombre ?? null,
            sinHorario: !horario && medico.dias.length === 0,
            cupos: porFecha.reduce((n, f) => n + f.cupos, 0),
            porFecha,
          });
        }
        const fechasPorInicio = new Map(
          planes.flatMap(({ medico, intervalos }) => intervalos.map((i) => [`${medico.profesionalId}:${i.inicio.toISOString()}`, i.fecha] as const)),
        );
        const cuposCreados = await tx.cupo.findMany({
          where: { generacionId: generacion.id },
          select: { profesionalId: true, inicio: true, fin: true },
          orderBy: { inicio: 'asc' },
        });
        const horasPorFecha = new Map<string, { inicio: string; fin: string }[]>();
        for (const cupo of cuposCreados) {
          const inicio = cupo.inicio.toISOString();
          const fecha = fechasPorInicio.get(`${cupo.profesionalId}:${inicio}`);
          if (!fecha) throw new Error('No se encontró la fecha de un cupo generado.');
          const clave = `${cupo.profesionalId}:${fecha}`;
          const horas = horasPorFecha.get(clave) ?? [];
          horas.push({ inicio, fin: cupo.fin.toISOString() });
          horasPorFecha.set(clave, horas);
        }
        const total = detalle.reduce((n, d) => n + d.cupos, 0);
        const final = await tx.agendaGeneracion.update({ where: { id: generacion.id }, data: { cupos: total } });
        const resultado = {
          ...this.vistaGeneracion(final),
          detalle: detalle.map((d) => ({
            ...d,
            porFecha: d.porFecha.map((f) => ({ ...f, horas: horasPorFecha.get(`${d.profesionalId}:${f.fecha}`) ?? [] })),
          })),
        };
        if (simular) throw new Simulacion(resultado);
        return resultado;
      });

    if (simular) {
      try {
        await ejecutar();
      } catch (e) {
        if (e instanceof Simulacion) return { ...e.resultado, id: null, simulada: true };
        throw e;
      }
    }
    const resultado = await ejecutar();
    await this.registrar('crear', 'agenda_generacion', resultado.id, actor, { despues: { ...dto, cupos: resultado.cupos } });
    return resultado;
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
    return filas.map((c) => ({ id: c.id, inicio: c.inicio, fin: c.fin, modalidad: c.modalidad, libre: c.citas.length === 0 }));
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
