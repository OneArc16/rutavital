import { ConflictException, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { Prisma, type CierreCaja } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Actor } from './recaudos.service.js';

export const MENSAJES_CIERRE = {
  cerrada: 'Su caja de este día ya está cerrada.',
  reciboCerrado: 'El recibo pertenece a una caja ya cerrada.',
} as const;

/** Bogotá is UTC−5 all year (no daylight saving). */
export function rangoDelDia(fecha: string): { desde: Date; hasta: Date } {
  const desde = new Date(`${fecha}T05:00:00Z`);
  return { desde, hasta: new Date(desde.getTime() + 24 * 60 * 60 * 1000) };
}

/** Serializes collecting and closing of one cashier in one sede (same transaction lock). */
export async function bloquearCaja(tx: Prisma.TransactionClient, usuarioId: string, sedeId: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`caja:${usuarioId}:${sedeId}`}))::text`;
}

export async function cajaCerrada(tx: Prisma.TransactionClient, usuarioId: string, sedeId: string, fecha: string) {
  return (await tx.cierreCaja.count({ where: { usuarioId, sedeId, fecha: new Date(`${fecha}T00:00:00Z`) } })) > 0;
}

const n = (d: Prisma.Decimal) => Number(d);

function vistaCierre(c: CierreCaja) {
  return {
    ...c,
    fecha: c.fecha.toISOString().slice(0, 10),
    totalEfectivo: n(c.totalEfectivo),
    totalTransferenciaQr: n(c.totalTransferenciaQr),
    totalDatafono: n(c.totalDatafono),
    totalElectronico: n(c.totalElectronico),
    totalAnulado: n(c.totalAnulado),
    efectivoContado: n(c.efectivoContado),
    diferencia: n(c.diferencia),
  };
}

/** Daily cash closing per cashier and sede (plan "Cierre de caja"). */
@Injectable()
export class CierresService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  resumen(fecha: string, actor: Actor) {
    return this.prisma.withSede(actor.sedeId, async (tx) => {
      const totales = await this.totales(tx, fecha, actor);
      const cierre = await tx.cierreCaja.findFirst({
        where: { usuarioId: actor.usuarioId, sedeId: actor.sedeId, fecha: new Date(`${fecha}T00:00:00Z`) },
      });
      return { fecha, ...totales, cierre: cierre ? vistaCierre(cierre) : null };
    });
  }

  async cerrar(fecha: string, efectivoContado: number, observaciones: string | undefined, actor: Actor) {
    const cierre = await this.prisma.withSede(actor.sedeId, async (tx) => {
      await bloquearCaja(tx, actor.usuarioId, actor.sedeId);
      if (await cajaCerrada(tx, actor.usuarioId, actor.sedeId, fecha)) throw new ConflictException(MENSAJES_CIERRE.cerrada);
      const t = await this.totales(tx, fecha, actor);
      return tx.cierreCaja.create({
        data: {
          usuarioId: actor.usuarioId,
          sedeId: actor.sedeId,
          fecha: new Date(`${fecha}T00:00:00Z`),
          totalEfectivo: t.porMedio.efectivo.total,
          totalTransferenciaQr: t.porMedio.transferencia_qr.total,
          totalDatafono: t.porMedio.datafono.total,
          totalElectronico: t.totalElectronico,
          totalAnulado: t.anulados.total,
          cantidadRecibos: t.porMedio.efectivo.cantidad + t.porMedio.transferencia_qr.cantidad + t.porMedio.datafono.cantidad,
          cantidadAnulados: t.anulados.cantidad,
          efectivoContado,
          diferencia: efectivoContado - t.totalEfectivo,
          observaciones: observaciones ?? null,
        },
      });
    });
    const vista = vistaCierre(cierre);
    await this.audit.record({
      accion: 'crear',
      entidad: 'cierre_caja',
      entidadId: cierre.id,
      usuarioId: actor.usuarioId,
      sedeId: actor.sedeId,
      ip: actor.ip,
      userAgent: actor.userAgent,
      despues: vista,
    });
    return vista;
  }

  listar(fecha: string, actor: Actor) {
    return this.prisma.withSede(actor.sedeId, async (tx) =>
      (await tx.cierreCaja.findMany({ where: { fecha: new Date(`${fecha}T00:00:00Z`) }, orderBy: { creadoEn: 'asc' } })).map(vistaCierre),
    );
  }

  private async totales(tx: Prisma.TransactionClient, fecha: string, actor: Actor) {
    const { desde, hasta } = rangoDelDia(fecha);
    const recibos = await tx.recaudo.findMany({
      where: { cajeroId: actor.usuarioId, sedeId: actor.sedeId, fecha: { gte: desde, lt: hasta } },
      select: { medioPago: true, valor: true, estado: true },
    });
    const porMedio = {
      efectivo: { cantidad: 0, total: 0 },
      transferencia_qr: { cantidad: 0, total: 0 },
      datafono: { cantidad: 0, total: 0 },
    };
    const anulados = { cantidad: 0, total: 0 };
    for (const r of recibos) {
      const destino = r.estado === 'anulado' ? anulados : porMedio[r.medioPago];
      destino.cantidad += 1;
      destino.total += Number(r.valor);
    }
    const totalEfectivo = porMedio.efectivo.total;
    const totalElectronico = porMedio.transferencia_qr.total + porMedio.datafono.total;
    return { porMedio, anulados, totalEfectivo, totalElectronico, total: totalEfectivo + totalElectronico };
  }
}
