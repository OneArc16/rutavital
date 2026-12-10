import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { RequestMeta } from '../auth/session.service.js';
import { Prisma, type EstadoAdmision, type MedioPago, type Recaudo } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { hoyEnBogota } from '@rutavital/shared';
import { bloquearCaja, cajaCerrada, MENSAJES_CIERRE, rangoDelDia } from './cierres.service.js';

export interface Actor extends RequestMeta {
  usuarioId: string;
  sedeId: string;
}

export const MENSAJES_RECAUDO = {
  admisionNoEncontrada: 'Admisión no encontrada.',
  estado: 'La admisión no está en un estado que permita cobrar.',
  sinValor: 'La admisión no tiene valor por cobrar.',
  pendiente: (motivo: string | null) => `La liquidación está pendiente: ${motivo ?? 'sin motivo'}`,
  duplicado: 'La admisión ya tiene un recibo vigente.',
  noEncontrado: 'Recibo no encontrado.',
  yaAnulado: 'El recibo ya está anulado.',
  yaExonerada: 'La admisión ya está exonerada.',
  reciboVigente: 'Anule el recibo vigente antes de exonerar.',
  estadoExoneracion: 'Solo se exonera una admisión activada o en atención.',
} as const;

const ESTADOS_COBRABLES: EstadoAdmision[] = ['activada', 'en_atencion', 'cerrada'];

export const formatoRecibo = (n: number) => `RC-${String(n).padStart(6, '0')}`;

export function vistaRecaudo(r: Recaudo) {
  return { ...r, recibo: formatoRecibo(r.numeroRecibo), valor: Number(r.valor) };
}

/**
 * Receipts (plan "Flujo de pago"): the value is the cuota settled at activation,
 * numbered per sede without gaps (the counter moves in the same transaction),
 * annulled with a reason and never deleted.
 */
@Injectable()
export class RecaudosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async recaudar(admisionId: string, medioPago: MedioPago, actor: Actor) {
    let recaudo: Recaudo;
    try {
      recaudo = await this.prisma.withSede(actor.sedeId, async (tx) => {
        await bloquearCaja(tx, actor.usuarioId, actor.sedeId);
        if (await cajaCerrada(tx, actor.usuarioId, actor.sedeId, hoyEnBogota())) {
          throw new ConflictException(MENSAJES_CIERRE.cerrada);
        }
        const a = await tx.admision.findUnique({ where: { id: admisionId } });
        if (!a) throw new NotFoundException(MENSAJES_RECAUDO.admisionNoEncontrada);
        if (!ESTADOS_COBRABLES.includes(a.estado)) throw new ConflictException(MENSAJES_RECAUDO.estado);
        if (a.cobroPendiente) throw new ConflictException(MENSAJES_RECAUDO.pendiente(a.cobroMotivo));
        if (a.cobroExonerado || a.cobroValor === null || Number(a.cobroValor) <= 0 || !a.cobroConcepto) {
          throw new ConflictException(MENSAJES_RECAUDO.sinValor);
        }
        if (await tx.recaudo.findFirst({ where: { admisionId, estado: 'vigente' } })) {
          throw new ConflictException(MENSAJES_RECAUDO.duplicado);
        }
        const [{ ultimo }] = await tx.$queryRaw<{ ultimo: number }[]>`
          INSERT INTO recibo_consecutivo (sede_id, ultimo) VALUES (${actor.sedeId}::uuid, 1)
          ON CONFLICT (sede_id) DO UPDATE SET ultimo = recibo_consecutivo.ultimo + 1
          RETURNING ultimo`;
        return tx.recaudo.create({
          data: {
            sedeId: actor.sedeId,
            admisionId,
            numeroRecibo: ultimo,
            concepto: a.cobroConcepto,
            valor: a.cobroValor,
            medioPago,
            cajeroId: actor.usuarioId,
          },
        });
      });
    } catch (error) {
      // Two cashiers on the same admission: the partial unique index keeps one valid receipt.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException(MENSAJES_RECAUDO.duplicado);
      }
      throw error;
    }
    const vista = vistaRecaudo(recaudo);
    await this.registrar('crear', recaudo.id, actor, { despues: { recibo: vista.recibo, admisionId, valor: vista.valor, medioPago } });
    return vista;
  }

  async anular(id: string, motivo: string, actor: Actor) {
    const anulado = await this.prisma.withSede(actor.sedeId, async (tx) => {
      const recibo = await tx.recaudo.findUnique({ where: { id } });
      if (!recibo) throw new NotFoundException(MENSAJES_RECAUDO.noEncontrado);
      // A closed cash day is final: annulling one of its receipts would change the closing.
      if (await cajaCerrada(tx, recibo.cajeroId, recibo.sedeId, hoyEnBogota(recibo.fecha))) {
        throw new ConflictException(MENSAJES_CIERRE.reciboCerrado);
      }
      const { count } = await tx.recaudo.updateMany({
        where: { id, estado: 'vigente' },
        data: { estado: 'anulado', motivoAnulacion: motivo, anuladoPorId: actor.usuarioId, anuladoEn: new Date() },
      });
      const r = await tx.recaudo.findUnique({ where: { id } });
      if (!r) throw new NotFoundException(MENSAJES_RECAUDO.noEncontrado);
      if (count !== 1) throw new ConflictException(MENSAJES_RECAUDO.yaAnulado);
      return r;
    });
    const vista = vistaRecaudo(anulado);
    await this.registrar('anular', id, actor, { antes: { estado: 'vigente' }, despues: { estado: 'anulado', motivo, valorReversado: vista.valor } });
    return vista;
  }

  /**
   * Manual exoneration (plan: "exige justificación y queda auditada"). A valid
   * receipt must be annulled first, so the refund is traced.
   */
  async exonerar(admisionId: string, justificacion: string, actor: Actor) {
    const { antes, despues } = await this.prisma.withSede(actor.sedeId, async (tx) => {
      const a = await tx.admision.findUnique({ where: { id: admisionId } });
      if (!a) throw new NotFoundException(MENSAJES_RECAUDO.admisionNoEncontrada);
      if (!['activada', 'en_atencion'].includes(a.estado)) throw new ConflictException(MENSAJES_RECAUDO.estadoExoneracion);
      if (a.cobroExonerado) throw new ConflictException(MENSAJES_RECAUDO.yaExonerada);
      if (a.cobroConcepto !== 'cuota_moderadora') throw new ConflictException(MENSAJES_RECAUDO.sinValor);
      if (await tx.recaudo.findFirst({ where: { admisionId, estado: 'vigente' } })) {
        throw new ConflictException(MENSAJES_RECAUDO.reciboVigente);
      }
      const nuevo = await tx.admision.update({
        where: { id: admisionId },
        data: { cobroValor: 0, cobroExonerado: true, cobroPendiente: false, cobroMotivo: `Exoneración manual: ${justificacion}` },
      });
      return { antes: cobroDe(a), despues: cobroDe(nuevo) };
    });
    await this.audit.record({
      accion: 'editar',
      entidad: 'admision',
      entidadId: admisionId,
      usuarioId: actor.usuarioId,
      sedeId: actor.sedeId,
      ip: actor.ip,
      userAgent: actor.userAgent,
      antes,
      despues,
      detalle: { exoneracionManual: true, justificacion },
    });
    return { id: admisionId, ...despues };
  }

  pendientes(fecha: string, actor: Actor) {
    return this.prisma.withSede(actor.sedeId, async (tx) => {
      const filas = await tx.admision.findMany({
        where: {
          sedeId: actor.sedeId,
          fechaAtencion: new Date(`${fecha}T00:00:00Z`),
          estado: { in: ESTADOS_COBRABLES },
          cobroExonerado: false,
          OR: [{ cobroPendiente: true }, { cobroConcepto: { not: null }, cobroValor: { gt: 0 } }],
          recaudos: { none: { estado: 'vigente' } },
        },
        select: {
          id: true,
          tipoAtencion: true,
          cobroConcepto: true,
          cobroValor: true,
          cobroPendiente: true,
          cobroMotivo: true,
          activadaEn: true,
          paciente: { select: { tipoDoc: true, numDoc: true, primerApellido: true, segundoApellido: true, primerNombre: true, segundoNombre: true } },
        },
        orderBy: { activadaEn: 'asc' },
      });
      return filas.map(({ id, cobroValor, ...resto }) => ({
        admisionId: id,
        ...resto,
        cobroValor: cobroValor === null ? null : Number(cobroValor),
      }));
    });
  }

  delDia(fecha: string, actor: Actor) {
    const { desde, hasta } = rangoDelDia(fecha);
    return this.prisma.withSede(actor.sedeId, async (tx) => {
      const filas = await tx.recaudo.findMany({
        where: { cajeroId: actor.usuarioId, sedeId: actor.sedeId, fecha: { gte: desde, lt: hasta } },
        include: { admision: { select: { paciente: { select: { tipoDoc: true, numDoc: true, primerApellido: true, segundoApellido: true, primerNombre: true, segundoNombre: true } } } } },
        orderBy: { numeroRecibo: 'desc' },
      });
      return filas.map(({ admision, ...r }) => ({ ...vistaRecaudo(r), paciente: admision.paciente }));
    });
  }

  /** Receipt with what is needed to print it. */
  async obtener(id: string, actor: Actor) {
    const r = await this.prisma.withSede(actor.sedeId, (tx) =>
      tx.recaudo.findUnique({
        where: { id },
        include: { admision: { select: { paciente: { select: { tipoDoc: true, numDoc: true, primerApellido: true, segundoApellido: true, primerNombre: true, segundoNombre: true } } } } },
      }),
    );
    if (!r) throw new NotFoundException(MENSAJES_RECAUDO.noEncontrado);
    const [sede, cajero] = await Promise.all([
      this.prisma.sede.findUniqueOrThrow({
        where: { id: r.sedeId },
        select: { id: true, nombre: true, codigoHabilitacionReps: true, institucion: { select: { razonSocial: true, nit: true } } },
      }),
      this.prisma.usuario.findUniqueOrThrow({ where: { id: r.cajeroId }, select: { nombres: true, apellidos: true } }),
    ]);
    const { admision, ...recaudo } = r;
    return {
      ...vistaRecaudo(recaudo),
      paciente: admision.paciente,
      sede,
      cajero: { nombre: `${cajero.nombres} ${cajero.apellidos}` },
    };
  }

  private registrar(accion: 'crear' | 'anular', id: string, actor: Actor, snapshot: { antes?: unknown; despues?: unknown }) {
    return this.audit.record({
      accion,
      entidad: 'recaudo',
      entidadId: id,
      usuarioId: actor.usuarioId,
      sedeId: actor.sedeId,
      ip: actor.ip,
      userAgent: actor.userAgent,
      ...snapshot,
    });
  }
}

function cobroDe(a: {
  cobroConcepto: string | null;
  cobroValor: Prisma.Decimal | null;
  cobroExonerado: boolean;
  cobroPendiente: boolean;
  cobroMotivo: string | null;
}) {
  return {
    cobroConcepto: a.cobroConcepto,
    cobroValor: a.cobroValor === null ? null : Number(a.cobroValor),
    cobroExonerado: a.cobroExonerado,
    cobroPendiente: a.cobroPendiente,
    cobroMotivo: a.cobroMotivo,
  };
}
