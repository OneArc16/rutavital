import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Bloqueo, Horario } from '@rutavital/shared';
import { MENSAJES_ADMISION, type Actor } from '../admisiones/admisiones.service.js';
import { ProfesionalesService } from '../admisiones/profesionales.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { BloqueoAgenda, HorarioProfesional } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { generarCupos } from './cupos.js';

export const MENSAJES_HORARIO = {
  superpuesto: 'El horario se cruza con otro horario del profesional.',
  noEncontrado: 'Horario no encontrado.',
  bloqueoNoEncontrado: 'Bloqueo no encontrado.',
} as const;

const dia = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const aDia = (s: string) => new Date(`${s}T00:00:00Z`);

export function vistaHorario(h: HorarioProfesional) {
  return { ...h, vigenteDesde: h.vigenteDesde.toISOString().slice(0, 10), vigenteHasta: dia(h.vigenteHasta) };
}

/**
 * Citas S2: weekly schedules (one sede each) and blocks of a professional. The
 * database rejects overlapping schedules; here that becomes a 409.
 */
@Injectable()
export class HorariosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly profesionales: ProfesionalesService,
    private readonly audit: AuditService,
  ) {}

  async listar(profesionalId: string) {
    const filas = await this.prisma.horarioProfesional.findMany({
      where: { profesionalId, activo: true },
      orderBy: [{ diaSemana: 'asc' }, { horaInicio: 'asc' }],
    });
    return filas.map(vistaHorario);
  }

  async crear(profesionalId: string, dto: Horario, actor: Actor) {
    await this.exigirSede(profesionalId, actor);
    let horario: HorarioProfesional;
    try {
      horario = await this.prisma.horarioProfesional.create({
        data: {
          profesionalId,
          sedeId: actor.sedeId,
          diaSemana: dto.diaSemana,
          horaInicio: dto.horaInicio,
          horaFin: dto.horaFin,
          duracionMinutos: dto.duracionMinutos,
          vigenteDesde: aDia(dto.vigenteDesde),
          vigenteHasta: dto.vigenteHasta ? aDia(dto.vigenteHasta) : null,
          creadoPorId: actor.usuarioId,
        },
      });
    } catch (error) {
      if (error instanceof Error && error.message.includes('horario_superpuesto')) throw new ConflictException(MENSAJES_HORARIO.superpuesto);
      throw error;
    }
    const vista = vistaHorario(horario);
    await this.registrar('crear', 'horario_profesional', horario.id, actor, { despues: vista });
    return vista;
  }

  /** Schedules of the active sede only; deactivating never deletes (existing appointments keep their history). */
  async desactivar(id: string, actor: Actor) {
    const actual = await this.prisma.horarioProfesional.findUnique({ where: { id } });
    if (!actual || actual.sedeId !== actor.sedeId) throw new NotFoundException(MENSAJES_HORARIO.noEncontrado);
    const h = await this.prisma.horarioProfesional.update({ where: { id }, data: { activo: false } });
    await this.registrar('editar', 'horario_profesional', id, actor, { antes: { activo: true }, despues: { activo: false } });
    return vistaHorario(h);
  }

  /** Citas S3: slots of the professional in the active sede between two days (Bogotá calendar). */
  async cupos(profesionalId: string, desde: string, hasta: string, actor: Actor) {
    const rangoDesde = new Date(`${desde}T05:00:00Z`);
    const rangoHasta = new Date(Date.parse(`${hasta}T05:00:00Z`) + 24 * 60 * 60 * 1000);
    const [horarios, bloqueos, citas] = await Promise.all([
      this.prisma.horarioProfesional.findMany({ where: { profesionalId, sedeId: actor.sedeId, activo: true } }),
      this.prisma.bloqueoAgenda.findMany({
        where: { profesionalId, activo: true, desde: { lt: rangoHasta }, hasta: { gt: rangoDesde } },
        select: { desde: true, hasta: true },
      }),
      this.prisma.withSede(actor.sedeId, (tx) =>
        tx.cita.findMany({
          // Overlapping the range, not only starting in it: an appointment may cross a slot boundary.
          where: { profesionalId, estado: { in: ['asignada', 'cumplida'] }, inicio: { lt: rangoHasta }, fin: { gt: rangoDesde } },
          select: { inicio: true, fin: true },
        }),
      ),
    ]);
    return generarCupos({ horarios: horarios.map(vistaHorario), bloqueos, ocupados: citas, desde, hasta, ahora: new Date() });
  }

  listarBloqueos(profesionalId: string) {
    return this.prisma.bloqueoAgenda.findMany({ where: { profesionalId, activo: true }, orderBy: { desde: 'asc' } });
  }

  async bloquear(profesionalId: string, dto: Bloqueo, actor: Actor) {
    await this.exigirSede(profesionalId, actor);
    const b = await this.prisma.bloqueoAgenda.create({
      data: { profesionalId, desde: new Date(dto.desde), hasta: new Date(dto.hasta), motivo: dto.motivo, creadoPorId: actor.usuarioId },
    });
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

  private async exigirSede(profesionalId: string, actor: Actor) {
    if (!(await this.profesionales.atiendeEn(profesionalId, actor.sedeId))) {
      throw new BadRequestException(MENSAJES_ADMISION.profesionalAjeno);
    }
  }

  private registrar(
    accion: 'crear' | 'editar',
    entidad: string,
    entidadId: string,
    actor: Actor,
    snapshot: { antes?: unknown; despues?: unknown },
  ) {
    return this.audit.record({ accion, entidad, entidadId, usuarioId: actor.usuarioId, sedeId: actor.sedeId, ip: actor.ip, userAgent: actor.userAgent, ...snapshot });
  }
}
