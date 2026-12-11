import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { hoyEnBogota, type TipoAtencion } from '@rutavital/shared';
import { AdmisionesService, MENSAJES_ADMISION, type Actor } from '../admisiones/admisiones.service.js';
import { AuditService } from '../audit/audit.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export const MENSAJES_CITA_API = {
  noEncontrada: 'Cita no encontrada.',
  cupoNoEncontrado: 'Cupo no encontrado.',
  cupoInactivo: 'Ese cupo ya no está disponible.',
  cupoTomado: 'Ese cupo ya está asignado.',
  pacienteOcupado: 'El paciente ya tiene una cita a esa hora.',
  estado: 'La cita no está en un estado que permita esta acción.',
  noEmpezada: 'La cita todavía no ha empezado.',
  soloHoy: 'Solo se registra la llegada de citas de hoy.',
} as const;

const INCLUDE = {
  paciente: { select: { id: true, tipoDoc: true, numDoc: true, primerApellido: true, segundoApellido: true, primerNombre: true, segundoNombre: true } },
  profesional: { select: { id: true, profesion: true, usuario: { select: { nombres: true, apellidos: true } } } },
} satisfies Prisma.CitaInclude;

type CitaCompleta = Prisma.CitaGetPayload<{ include: typeof INCLUDE }>;

function vistaCita(c: CitaCompleta) {
  const { profesional, ...resto } = c;
  return {
    ...resto,
    profesional: { id: profesional.id, profesion: profesional.profesion, nombre: `${profesional.usuario.nombres} ${profesional.usuario.apellidos}` },
  };
}

/** Start and end of a Bogotá calendar day (UTC−5). */
function rangoDelDia(dia: string) {
  const desde = new Date(`${dia}T05:00:00Z`);
  return { desde, hasta: new Date(desde.getTime() + 24 * 60 * 60 * 1000) };
}

export interface AsignarCita {
  pacienteId: string;
  cupoId: string;
  tipoAtencion?: TipoAtencion;
  nota?: string;
}

/**
 * Citas S4, S5: admissions assign appointments in free slots, cancel them with a
 * reason, mark no-shows and register the arrival (which opens the admission).
 * Appointments are per sede (RLS); the database prevents double booking.
 */
@Injectable()
export class CitasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly admisiones: AdmisionesService,
    private readonly audit: AuditService,
  ) {}

  /** Citas S9: an appointment takes a stored slot of the active sede that is active and has not started. */
  async asignar(dto: AsignarCita, actor: Actor) {
    if (!(await this.prisma.paciente.findUnique({ where: { id: dto.pacienteId }, select: { id: true } }))) {
      throw new NotFoundException(MENSAJES_ADMISION.pacienteNoEncontrado);
    }
    const cupo = await this.prisma.withSede(actor.sedeId, (tx) => tx.cupo.findUnique({ where: { id: dto.cupoId } }));
    if (!cupo) throw new NotFoundException(MENSAJES_CITA_API.cupoNoEncontrado);
    if (!cupo.activo || cupo.inicio <= new Date()) throw new ConflictException(MENSAJES_CITA_API.cupoInactivo);

    let cita: CitaCompleta;
    try {
      cita = await this.prisma.withSede(actor.sedeId, (tx) =>
        tx.cita.create({
          data: {
            sedeId: actor.sedeId,
            pacienteId: dto.pacienteId,
            cupoId: cupo.id,
            profesionalId: cupo.profesionalId,
            inicio: cupo.inicio,
            fin: cupo.fin,
            tipoAtencion: dto.tipoAtencion ?? null,
            nota: dto.nota ?? null,
            asignadaPorId: actor.usuarioId,
          },
          include: INCLUDE,
        }),
      );
    } catch (error) {
      // Two clerks on the same slot: the partial unique indexes decide; tell which one was hit.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const detalle = `${error.message} ${JSON.stringify(error.meta ?? {})}`;
        throw new ConflictException(detalle.includes('paciente') ? MENSAJES_CITA_API.pacienteOcupado : MENSAJES_CITA_API.cupoTomado);
      }
      // Overlapping times of the professional (exclusion constraint), e.g. after a slot length change.
      if (error instanceof Error && error.message.includes('cita_profesional_sin_solape')) throw new ConflictException(MENSAJES_CITA_API.cupoTomado);
      throw error;
    }
    const vista = vistaCita(cita);
    await this.registrar('crear', cita.id, actor, { despues: { pacienteId: dto.pacienteId, cupoId: cupo.id, profesionalId: cupo.profesionalId, inicio: cupo.inicio } });
    return vista;
  }

  listarDia(fecha: string, profesionalId: string | undefined, actor: Actor) {
    const { desde, hasta } = rangoDelDia(fecha);
    return this.prisma.withSede(actor.sedeId, async (tx) =>
      (
        await tx.cita.findMany({
          where: { inicio: { gte: desde, lt: hasta }, ...(profesionalId ? { profesionalId } : {}) },
          include: INCLUDE,
          orderBy: [{ inicio: 'asc' }, { asignadaEn: 'asc' }],
        })
      ).map(vistaCita),
    );
  }

  proximasDePaciente(pacienteId: string, actor: Actor) {
    return this.prisma.withSede(actor.sedeId, async (tx) =>
      (
        await tx.cita.findMany({
          where: { pacienteId, estado: 'asignada', inicio: { gte: new Date() } },
          include: INCLUDE,
          orderBy: { inicio: 'asc' },
        })
      ).map(vistaCita),
    );
  }

  async cancelar(id: string, motivo: string, actor: Actor) {
    const cita = await this.prisma.withSede(actor.sedeId, async (tx) => {
      await this.buscar(tx, id);
      const { count } = await tx.cita.updateMany({ where: { id, estado: 'asignada' }, data: { estado: 'cancelada', motivoCancelacion: motivo } });
      if (count !== 1) throw new ConflictException(MENSAJES_CITA_API.estado);
      return this.buscar(tx, id);
    });
    await this.registrar('anular', id, actor, { antes: { estado: 'asignada' }, despues: { estado: 'cancelada', motivo } });
    return vistaCita(cita);
  }

  async noAsistio(id: string, actor: Actor) {
    const cita = await this.prisma.withSede(actor.sedeId, async (tx) => {
      const actual = await this.buscar(tx, id);
      if (actual.estado !== 'asignada') throw new ConflictException(MENSAJES_CITA_API.estado);
      if (actual.inicio > new Date()) throw new ConflictException(MENSAJES_CITA_API.noEmpezada);
      const { count } = await tx.cita.updateMany({ where: { id, estado: 'asignada' }, data: { estado: 'no_asistio' } });
      if (count !== 1) throw new ConflictException(MENSAJES_CITA_API.estado);
      return this.buscar(tx, id);
    });
    await this.registrar('editar', id, actor, { antes: { estado: 'asignada' }, despues: { estado: 'no_asistio' } });
    return vistaCita(cita);
  }

  /** Citas S5: the admission and the fulfilled appointment are written in one transaction. */
  async llegada(id: string, actor: Actor) {
    const { cita, admisionId } = await this.prisma.withSede(actor.sedeId, async (tx) => {
      const actual = await this.buscar(tx, id);
      if (actual.estado !== 'asignada') throw new ConflictException(MENSAJES_CITA_API.estado);
      if (hoyEnBogota(actual.inicio) !== hoyEnBogota()) throw new ConflictException(MENSAJES_CITA_API.soloHoy);
      const admision = await this.admisiones.crearRegistrada(tx, actual.pacienteId, actor);
      const { count } = await tx.cita.updateMany({ where: { id, estado: 'asignada' }, data: { estado: 'cumplida', admisionId: admision.id } });
      if (count !== 1) throw new ConflictException(MENSAJES_CITA_API.estado);
      return { cita: await this.buscar(tx, id), admisionId: admision.id };
    });
    await this.admisiones.auditarRegistro(admisionId, cita.pacienteId, actor);
    await this.registrar('editar', id, actor, { antes: { estado: 'asignada' }, despues: { estado: 'cumplida', admisionId } });
    return vistaCita(cita);
  }

  private async buscar(tx: Prisma.TransactionClient, id: string) {
    const c = await tx.cita.findUnique({ where: { id }, include: INCLUDE });
    if (!c) throw new NotFoundException(MENSAJES_CITA_API.noEncontrada);
    return c;
  }

  private registrar(accion: 'crear' | 'editar' | 'anular', id: string, actor: Actor, snapshot: { antes?: unknown; despues?: unknown }) {
    return this.audit.record({ accion, entidad: 'cita', entidadId: id, usuarioId: actor.usuarioId, sedeId: actor.sedeId, ip: actor.ip, userAgent: actor.userAgent, ...snapshot });
  }
}
