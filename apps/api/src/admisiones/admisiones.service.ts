import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { cursoDeVida, hoyEnBogota, type EstadoAdmision, type TipoAtencion } from '@rutavital/shared';
import { AuditService } from '../audit/audit.service.js';
import type { RequestMeta } from '../auth/session.service.js';
import type { Prisma, RangoIngreso, Regimen, TipoAfiliado } from '../generated/prisma/client.js';
import { ContratosService } from '../contratos/contratos.service.js';
import { ExencionesService } from '../tarifas/exenciones.service.js';
import { liquidarCuota } from '../tarifas/liquidacion.js';
import { TarifasService } from '../tarifas/tarifas.service.js';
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
  sinRegistroProfesional: 'Su usuario no está registrado como profesional.',
  variosContratos: 'Hay varios contratos vigentes para esta EPS, régimen y sede; elija uno.',
  contratoNoAplica: 'El contrato no está vigente para esta admisión.',
} as const;

const INCLUDE = {
  paciente: {
    select: { id: true, tipoDoc: true, numDoc: true, primerApellido: true, segundoApellido: true, primerNombre: true, segundoNombre: true, fechaNacimiento: true },
  },
  profesional: { select: { id: true, profesion: true, usuario: { select: { nombres: true, apellidos: true } } } },
  cita: { select: { id: true, profesionalId: true, inicio: true, tipoAtencion: true } },
} satisfies Prisma.AdmisionInclude;

type AdmisionCompleta = Prisma.AdmisionGetPayload<{ include: typeof INCLUDE }>;

const fecha = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const aFecha = (s: string) => new Date(`${s}T00:00:00Z`);
const porNombre = new Intl.Collator('es', { sensitivity: 'base' });

function apellidoNombre(p: { apellidos: string; nombres: string }) {
  return `${p.apellidos} ${p.nombres}`;
}

export function vistaAdmision(a: AdmisionCompleta) {
  const { paciente, profesional, fechaAtencion, cobroValor, cita, ...resto } = a;
  return {
    ...resto,
    // Citas S5: the appointment this admission came from, to start the activation with its data.
    cita: cita ? { id: cita.id, profesionalId: cita.profesionalId, fecha: hoyEnBogota(cita.inicio), tipoAtencion: cita.tipoAtencion } : null,
    cobroValor: cobroValor === null ? null : Number(cobroValor),
    fechaAtencion: fecha(fechaAtencion),
    paciente: { ...paciente, fechaNacimiento: fecha(paciente.fechaNacimiento) },
    profesional: profesional
      ? {
          id: profesional.id,
          profesion: profesional.profesion,
          nombre: `${profesional.usuario.nombres} ${profesional.usuario.apellidos}`,
          nombres: profesional.usuario.nombres,
          apellidos: profesional.usuario.apellidos,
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
    private readonly contratos: ContratosService,
    private readonly tarifas: TarifasService,
    private readonly exenciones: ExencionesService,
    private readonly audit: AuditService,
  ) {}

  /** Contracts in force that may pay for this admission on the given date (activation choices). */
  async contratosCandidatos(id: string, fechaAtencion: string, actor: Actor) {
    const paciente = await this.prisma.withSede(actor.sedeId, async (tx) => {
      const a = await this.buscar(tx, id);
      return tx.paciente.findUniqueOrThrow({ where: { id: a.pacienteId }, select: { epsCodigo: true, regimen: true } });
    });
    return this.contratos.vigentes(paciente.epsCodigo, paciente.regimen, actor.sedeId, fechaAtencion);
  }

  /** Cuota moderadora of the activation day; never blocks the attention (pending instead). */
  private async liquidar(
    tipoAtencion: TipoAtencion,
    p: { regimen: Regimen; tipoAfiliado: TipoAfiliado | null; rangoIngreso: RangoIngreso | null },
    fechaAtencion: string,
  ) {
    const exencion = await this.exenciones.aplicable(p.regimen, tipoAtencion, fechaAtencion);
    const valorTarifa =
      p.regimen === 'contributivo' && p.tipoAfiliado && p.rangoIngreso
        ? await this.tarifas.valorVigente(p.regimen, p.tipoAfiliado, p.rangoIngreso, 'cuota_moderadora', fechaAtencion)
        : null;
    return liquidarCuota({ tipoAtencion, regimen: p.regimen, tipoAfiliado: p.tipoAfiliado, rango: p.rangoIngreso, exencion, valorTarifa });
  }

  /**
   * One contract in force → taken; several → the clerk must choose one of them;
   * none → no contract (particular). The CUPS is unknown at activation.
   */
  private async elegirContrato(
    epsCodigo: string | null,
    regimen: Regimen,
    fechaAtencion: string,
    contratoId: string | undefined,
    actor: Actor,
  ) {
    const candidatos = await this.contratos.vigentes(epsCodigo, regimen, actor.sedeId, fechaAtencion);
    if (contratoId) {
      const elegido = candidatos.find((c) => c.id === contratoId);
      if (!elegido) throw new BadRequestException(MENSAJES_ADMISION.contratoNoAplica);
      return elegido;
    }
    if (candidatos.length > 1) throw new BadRequestException(MENSAJES_ADMISION.variosContratos);
    return candidatos[0] ?? null;
  }

  async registrar(pacienteId: string, actor: Actor) {
    const paciente = await this.prisma.paciente.findUnique({ where: { id: pacienteId }, select: { id: true } });
    if (!paciente) throw new NotFoundException(MENSAJES_ADMISION.pacienteNoEncontrado);
    const creada = await this.prisma.withSede(actor.sedeId, (tx) => this.crearRegistrada(tx, pacienteId, actor));
    await this.auditarRegistro(creada.id, pacienteId, actor);
    return vistaAdmision(creada);
  }

  /**
   * The patient's arrival as a registered admission, inside the caller's sede transaction
   * (citas S5 links it to the appointment in the same transaction). Audit with `auditarRegistro`.
   */
  crearRegistrada(tx: Prisma.TransactionClient, pacienteId: string, actor: Actor) {
    return tx.admision.create({ data: { pacienteId, sedeId: actor.sedeId, registradaPorId: actor.usuarioId }, include: INCLUDE });
  }

  auditarRegistro(admisionId: string, pacienteId: string, actor: Actor) {
    return this.registrarAuditoria('crear', admisionId, actor, { despues: { estado: 'registrada', pacienteId } });
  }

  obtener(id: string, actor: Actor) {
    return this.prisma.withSede(actor.sedeId, async (tx) => vistaAdmision(await this.buscar(tx, id)));
  }

  async activar(
    id: string,
    dto: {
      tipoAtencion: TipoAtencion;
      profesionalId: string;
      fechaAtencion: string;
      numeroAutorizacion?: string;
      contratoId?: string;
    },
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
        select: { fechaNacimiento: true, sexoBiologico: true, epsCodigo: true, regimen: true, tipoAfiliado: true, rangoIngreso: true },
      });
      if (dto.tipoAtencion === 'materno_perinatal' && paciente.sexoBiologico === 'H') {
        throw new BadRequestException(MENSAJES_ADMISION.maternoHombre);
      }
      const contrato = await this.elegirContrato(paciente.epsCodigo, paciente.regimen, dto.fechaAtencion, dto.contratoId, actor);
      const cobro = await this.liquidar(dto.tipoAtencion, paciente, dto.fechaAtencion);
      const cambios = {
        tipoAtencion: dto.tipoAtencion,
        profesionalId: dto.profesionalId,
        fechaAtencion: aFecha(dto.fechaAtencion),
        cursoVida: cursoDeVida(fecha(paciente.fechaNacimiento)!, dto.fechaAtencion),
        // Snapshot of the activation day (S4).
        epsCodigo: paciente.epsCodigo,
        regimen: paciente.regimen,
        numeroAutorizacion: dto.numeroAutorizacion ?? null,
        contratoId: contrato?.id ?? null,
        cucon: contrato?.cucon ?? null,
        modalidadContrato: contrato?.modalidad ?? null,
        // Settlement of this day: later tariff changes never alter it.
        tipoAfiliado: paciente.tipoAfiliado,
        rangoIngreso: paciente.rangoIngreso,
        cobroConcepto: cobro.concepto,
        cobroValor: cobro.valor,
        cobroExonerado: cobro.exonerado,
        cobroPendiente: cobro.pendiente,
        cobroMotivo: cobro.motivo,
        exencionId: cobro.exencionId,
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

  /** Daily agenda of the sede: every admission of the date, grouped by professional, in arrival order. */
  async agenda(fechaAtencion: string, profesionalId: string | undefined, actor: Actor) {
    const filas = await this.prisma.withSede(actor.sedeId, (tx) =>
      tx.admision.findMany({
        where: { fechaAtencion: aFecha(fechaAtencion), ...(profesionalId ? { profesionalId } : {}) },
        include: INCLUDE,
        orderBy: [{ activadaEn: 'asc' }, { registradaEn: 'asc' }],
      }),
    );
    const grupos = new Map<string, { profesional: NonNullable<ReturnType<typeof vistaAdmision>['profesional']>; admisiones: ReturnType<typeof vistaAdmision>[] }>();
    for (const fila of filas) {
      const vista = vistaAdmision(fila);
      if (!vista.profesional) continue;
      const grupo = grupos.get(vista.profesional.id) ?? { profesional: vista.profesional, admisiones: [] };
      grupo.admisiones.push(vista);
      grupos.set(vista.profesional.id, grupo);
    }
    // Spanish collation in code: the database collation may not order accents as Spanish does.
    const profesionales = [...grupos.values()].sort((a, b) => porNombre.compare(apellidoNombre(a.profesional), apellidoNombre(b.profesional)));
    return { fecha: fechaAtencion, profesionales };
  }

  /** Professional tray: today's patients activated for the caller, in arrival (activation) order. */
  async bandeja(actor: Actor) {
    const profesional = await this.prisma.profesional.findUnique({ where: { usuarioId: actor.usuarioId } });
    if (!profesional?.activo) throw new ForbiddenException(MENSAJES_ADMISION.sinRegistroProfesional);
    const filas = await this.prisma.withSede(actor.sedeId, (tx) =>
      tx.admision.findMany({
        where: { profesionalId: profesional.id, fechaAtencion: aFecha(hoyEnBogota()), estado: { in: ['activada', 'en_atencion'] } },
        include: INCLUDE,
        orderBy: { activadaEn: 'asc' },
      }),
    );
    return filas.map(vistaAdmision);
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
