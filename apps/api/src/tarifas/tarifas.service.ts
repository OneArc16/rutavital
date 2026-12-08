import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { RequestMeta } from '../auth/session.service.js';
import { Prisma, type ConceptoCobro, type RangoIngreso, type Regimen, type TipoAfiliado } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface Actor extends RequestMeta {
  usuarioId: string;
  sedeId?: string;
}

export interface TarifaDatos {
  anio: number;
  regimen: Regimen;
  tipoAfiliado: TipoAfiliado;
  rango: RangoIngreso;
  concepto: ConceptoCobro;
  valorUvb?: number | null;
  valorPesos?: number | null;
  topeEvento?: number | null;
  topeAnual?: number | null;
}

export const MENSAJES_TARIFA = {
  sinValor: 'Indique el valor en UVB o en pesos.',
  duplicada: 'Ya existe una tarifa para ese año, régimen, tipo de afiliado, rango y concepto.',
  noEncontrada: 'Tarifa no encontrada.',
  sinOrigen: (anio: number) => `No hay tarifas en ${anio}.`,
  destinoOcupado: (anio: number) => `La vigencia ${anio} ya tiene tarifas.`,
  aviso: (anio: number) => `Cargue las tarifas de ${anio} antes del 1 de enero.`,
} as const;

const num = (d: Prisma.Decimal | null) => (d === null ? null : Number(d));
const fecha = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Value in pesos: the published pesos value when present; otherwise UVB × the
 * year's UVB rounded to the nearest hundred pesos (assumption, see feature log).
 */
export function valorEnPesos(valorUvb: number | null, valorPesos: number | null, uvb: number | null): number | null {
  if (valorPesos !== null) return valorPesos;
  if (valorUvb === null || uvb === null) return null;
  return Math.round((valorUvb * uvb) / 100) * 100;
}

type Tarifa = Prisma.TarifaModeradoraGetPayload<object>;

function vista(t: Tarifa, uvb: number | null) {
  const valorUvb = num(t.valorUvb);
  const valorPesos = num(t.valorPesos);
  return {
    id: t.id,
    anio: t.anio,
    vigenciaDesde: fecha(t.vigenciaDesde),
    vigenciaHasta: fecha(t.vigenciaHasta),
    regimen: t.regimen,
    tipoAfiliado: t.tipoAfiliado,
    rango: t.rango,
    concepto: t.concepto,
    valorUvb,
    valorPesos,
    topeEvento: num(t.topeEvento),
    topeAnual: num(t.topeAnual),
    valorCalculado: valorEnPesos(valorUvb, valorPesos, uvb),
  };
}

@Injectable()
export class TarifasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async guardarUvb(anio: number, valor: number, norma: string, actor: Actor) {
    const antes = await this.prisma.uvb.findUnique({ where: { anio } });
    const fila = await this.prisma.uvb.upsert({ where: { anio }, create: { anio, valor, norma }, update: { valor, norma } });
    const resultado = { anio, valor: Number(fila.valor), norma: fila.norma };
    await this.registrar(antes ? 'editar' : 'crear', 'uvb', String(anio), actor, {
      antes: antes ? { valor: Number(antes.valor), norma: antes.norma } : undefined,
      despues: resultado,
    });
    return resultado;
  }

  async listar(anio: number) {
    const [filas, uvb] = await Promise.all([
      this.prisma.tarifaModeradora.findMany({
        where: { anio },
        orderBy: [{ concepto: 'asc' }, { regimen: 'asc' }, { tipoAfiliado: 'asc' }, { rango: 'asc' }],
      }),
      this.uvbDe(anio),
    ]);
    return filas.map((t) => vista(t, uvb));
  }

  async crear(dto: TarifaDatos, actor: Actor) {
    if (dto.valorUvb == null && dto.valorPesos == null) throw new BadRequestException(MENSAJES_TARIFA.sinValor);
    let creada: Tarifa;
    try {
      creada = await this.prisma.tarifaModeradora.create({
        data: { ...dto, vigenciaDesde: new Date(`${dto.anio}-01-01T00:00:00Z`), vigenciaHasta: new Date(`${dto.anio}-12-31T00:00:00Z`) },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException(MENSAJES_TARIFA.duplicada);
      }
      throw error;
    }
    const resultado = vista(creada, await this.uvbDe(dto.anio));
    await this.registrar('crear', 'tarifa_moderadora', creada.id, actor, { despues: resultado });
    return resultado;
  }

  async actualizar(id: string, cambios: Pick<TarifaDatos, 'valorUvb' | 'valorPesos' | 'topeEvento' | 'topeAnual'>, actor: Actor) {
    const actual = await this.prisma.tarifaModeradora.findUnique({ where: { id } });
    if (!actual) throw new NotFoundException(MENSAJES_TARIFA.noEncontrada);
    const uvb = await this.uvbDe(actual.anio);
    const final = { ...vista(actual, uvb), ...cambios };
    if (final.valorUvb == null && final.valorPesos == null) throw new BadRequestException(MENSAJES_TARIFA.sinValor);

    const actualizada = await this.prisma.tarifaModeradora.update({ where: { id }, data: cambios });
    const resultado = vista(actualizada, uvb);
    await this.registrar('editar', 'tarifa_moderadora', id, actor, { antes: vista(actual, uvb), despues: resultado });
    return resultado;
  }

  /** "Crear vigencia siguiente": copies a year into the next one, effective from 1 January. */
  async crearVigenciaSiguiente(anio: number, actor: Actor) {
    const siguiente = anio + 1;
    const origen = await this.prisma.tarifaModeradora.findMany({ where: { anio } });
    if (origen.length === 0) throw new NotFoundException(MENSAJES_TARIFA.sinOrigen(anio));
    if ((await this.prisma.tarifaModeradora.count({ where: { anio: siguiente } })) > 0) {
      throw new ConflictException(MENSAJES_TARIFA.destinoOcupado(siguiente));
    }
    await this.prisma.tarifaModeradora.createMany({
      data: origen.map((t) => ({
        anio: siguiente,
        vigenciaDesde: new Date(`${siguiente}-01-01T00:00:00Z`),
        vigenciaHasta: new Date(`${siguiente}-12-31T00:00:00Z`),
        regimen: t.regimen,
        tipoAfiliado: t.tipoAfiliado,
        rango: t.rango,
        concepto: t.concepto,
        valorUvb: t.valorUvb,
        valorPesos: t.valorPesos,
        topeEvento: t.topeEvento,
        topeAnual: t.topeAnual,
      })),
    });
    const resultado = { anio: siguiente, copiadas: origen.length };
    await this.registrar('crear', 'tarifa_moderadora', `vigencia-${siguiente}`, actor, { despues: { ...resultado, desde: anio } });
    return resultado;
  }

  /** From 1 December the system warns when next year's fees are not loaded (plan). */
  async estado(hoy: string) {
    const anio = Number(hoy.slice(0, 4));
    const anioSiguiente = anio + 1;
    const cargado = (await this.prisma.tarifaModeradora.count({ where: { anio: anioSiguiente } })) > 0;
    const diciembre = hoy.slice(5, 7) === '12';
    return { anioSiguiente, cargado, aviso: diciembre && !cargado ? MENSAJES_TARIFA.aviso(anioSiguiente) : null };
  }

  /** Value in pesos of the tariff in force on a date, or null when none is loaded. */
  async valorVigente(regimen: Regimen, tipoAfiliado: TipoAfiliado, rango: RangoIngreso, concepto: ConceptoCobro, fecha: string) {
    const dia = new Date(`${fecha}T00:00:00Z`);
    const t = await this.prisma.tarifaModeradora.findFirst({
      where: { regimen, tipoAfiliado, rango, concepto, vigenciaDesde: { lte: dia }, vigenciaHasta: { gte: dia } },
    });
    if (!t) return null;
    return valorEnPesos(num(t.valorUvb), num(t.valorPesos), await this.uvbDe(t.anio));
  }

  async uvbDe(anio: number): Promise<number | null> {
    const fila = await this.prisma.uvb.findUnique({ where: { anio } });
    return fila ? Number(fila.valor) : null;
  }

  private registrar(accion: 'crear' | 'editar', entidad: string, id: string, actor: Actor, snapshot: { antes?: unknown; despues?: unknown }) {
    return this.audit.record({
      accion,
      entidad,
      entidadId: id,
      usuarioId: actor.usuarioId,
      sedeId: actor.sedeId,
      ip: actor.ip,
      userAgent: actor.userAgent,
      ...snapshot,
    });
  }
}
