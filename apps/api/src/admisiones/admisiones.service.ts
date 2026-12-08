import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { cursoDeVida, hoyEnBogota, type EstadoAdmision, type TipoAtencion } from '@rutavital/shared';
import { AuditService } from '../audit/audit.service.js';
import type { RequestMeta } from '../auth/session.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ProfesionalesService } from './profesionales.service.js';

export interface Actor extends RequestMeta {
  usuarioId: string;
  sedeId: string;
}

export const MENSAJES_ADMISION = {
  noEncontrada: 'Admisión no encontrada.',
  pacienteNoEncontrado: 'Paciente no encontrado.',
  estadoInvalido: 'La admisión no está en un estado que permita esta acción.',
  profesionalAjeno: 'El profesional no atiende en esta sede.',
  fechaPasada: 'La fecha de atención no puede ser anterior a hoy.',
  maternoHombre: 'La ruta materno perinatal no aplica a pacientes de sexo biológico hombre.',
} as const;

const INCLUDE = {
  paciente: { select: { id: true, tipoDoc: true, numDoc: true, nombres: true, apellidos: true, fechaNacimiento: true } },
  profesional: { select: { id: true, profesion: true, usuario: { select: { nombres: true, apellidos: true } } } },
} satisfies Prisma.AdmisionInclude;

type AdmisionCompleta = Prisma.AdmisionGetPayload<{ include: typeof INCLUDE }>;

const fecha = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export function vistaAdmision(a: AdmisionCompleta) {
  const { paciente, profesional, fechaAtencion, ...resto } = a;
  return {
    ...resto,
    fechaAtencion: fecha(fechaAtencion),
    paciente: { ...paciente, fechaNacimiento: fecha(paciente.fechaNacimiento) },
    profesional: profesional
      ? {
          id: profesional.id,
          profesion: profesional.profesion,
          nombre: `${profesional.usuario.nombres} ${profesional.usuario.apellidos}`,
        }
      : null,
  };
}

/**
 * Admissions are per sede: every query runs inside `withSede`, so Row Level
 * Security hides other sedes (a foreign id answers 404). Transitions are
 * conditional updates, so two concurrent actions cannot both succeed.
 */
@Injectable()
export class AdmisionesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly profesionales: ProfesionalesService,
    private readonly audit: AuditService,
  ) {}

  async registrar(pacienteId: string, actor: Actor) {
    const paciente = await this.prisma.paciente.findUnique({ where: { id: pacienteId }, select: { id: true } });
    if (!paciente) throw new NotFoundException(MENSAJES_ADMISION.pacienteNoEncontrado);
    const creada = await this.prisma.withSede(actor.sedeId, (tx) =>
      tx.admision.create({
        data: { pacienteId, sedeId: actor.sedeId, registradaPorId: actor.usuarioId },
        include: INCLUDE,
      }),
    );
    await this.registrarAuditoria('crear', creada.id, actor, { despues: { estado: 'registrada', pacienteId } });
    return vistaAdmision(creada);
  }

  obtener(id: string, actor: Actor) {
    return this.prisma.withSede(actor.sedeId, async (tx) => vistaAdmision(await this.buscar(tx, id)));
  }

  async activar(
    id: string,
    dto: { tipoAtencion: TipoAtencion; profesionalId: string; fechaAtencion: string; numeroAutorizacion?: string },
    actor: Actor,
  ) {
    if (dto.fechaAtencion < hoyEnBogota()) throw new BadRequestException(MENSAJES_ADMISION.fechaPasada);
    if (!(await this.profesionales.atiendeEn(dto.profesionalId, actor.sedeId))) {
      throw new BadRequestException(MENSAJES_ADMISION.profesionalAjeno);
    }

    const datos = await this.prisma.withSede(actor.sedeId, async (tx) => {
      const actual = await this.buscar(tx, id);
      const paciente = await tx.paciente.findUniqueOrThrow({
        where: { id: actual.pacienteId },
        select: { fechaNacimiento: true, sexoBiologico: true, epsCodigo: true, regimen: true },
      });
      if (dto.tipoAtencion === 'materno_perinatal' && paciente.sexoBiologico === 'H') {
        throw new BadRequestException(MENSAJES_ADMISION.maternoHombre);
      }
      const cambios = {
        tipoAtencion: dto.tipoAtencion,
        profesionalId: dto.profesionalId,
        fechaAtencion: new Date(`${dto.fechaAtencion}T00:00:00Z`),
        cursoVida: cursoDeVida(fecha(paciente.fechaNacimiento)!, dto.fechaAtencion),
        // Snapshot of the activation day (S4).
        epsCodigo: paciente.epsCodigo,
        regimen: paciente.regimen,
        numeroAutorizacion: dto.numeroAutorizacion ?? null,
        activadaPorId: actor.usuarioId,
        activadaEn: new Date(),
      };
      await this.transitar(tx, id, ['registrada'], 'activada', cambios);
      return { ...cambios, fechaAtencion: dto.fechaAtencion };
    });

    await this.registrarAuditoria('editar', id, actor, { antes: { estado: 'registrada' }, despues: { estado: 'activada', ...datos } });
    return this.obtener(id, actor);
  }

  async anular(id: string, motivo: string, actor: Actor) {
    const antes = await this.prisma.withSede(actor.sedeId, async (tx) => {
      const actual = await this.buscar(tx, id);
      await this.transitar(tx, id, ['registrada', 'activada'], 'anulada', {
        motivoAnulacion: motivo,
        anuladaPorId: actor.usuarioId,
        anuladaEn: new Date(),
      });
      return actual.estado;
    });
    await this.registrarAuditoria('anular', id, actor, { antes: { estado: antes }, despues: { estado: 'anulada', motivo } });
    return this.obtener(id, actor);
  }

  async noAsistio(id: string, actor: Actor) {
    await this.prisma.withSede(actor.sedeId, async (tx) => {
      await this.buscar(tx, id);
      await this.transitar(tx, id, ['activada'], 'no_asistio', { inasistenciaEn: new Date() });
    });
    await this.registrarAuditoria('editar', id, actor, { antes: { estado: 'activada' }, despues: { estado: 'no_asistio' } });
    return this.obtener(id, actor);
  }

  private async buscar(tx: Prisma.TransactionClient, id: string): Promise<AdmisionCompleta> {
    const a = await tx.admision.findUnique({ where: { id }, include: INCLUDE });
    if (!a) throw new NotFoundException(MENSAJES_ADMISION.noEncontrada);
    return a;
  }

  /** Atomic: only succeeds while the admission is still in one of `desde`. */
  private async transitar(
    tx: Prisma.TransactionClient,
    id: string,
    desde: EstadoAdmision[],
    hacia: EstadoAdmision,
    data: Prisma.AdmisionUncheckedUpdateManyInput,
  ) {
    const { count } = await tx.admision.updateMany({ where: { id, estado: { in: desde } }, data: { ...data, estado: hacia } });
    if (count !== 1) throw new ConflictException(MENSAJES_ADMISION.estadoInvalido);
  }

  private registrarAuditoria(
    accion: 'crear' | 'editar' | 'anular',
    admisionId: string,
    actor: Actor,
    snapshot: { antes?: unknown; despues?: unknown },
  ) {
    return this.audit.record({
      accion,
      entidad: 'admision',
      entidadId: admisionId,
      usuarioId: actor.usuarioId,
      sedeId: actor.sedeId,
      ip: actor.ip,
      userAgent: actor.userAgent,
      ...snapshot,
    });
  }
}
