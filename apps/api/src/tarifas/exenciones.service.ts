import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { Exencion, Regimen, TipoAtencion, TipoExencion } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Actor } from './tarifas.service.js';

export interface ExencionDatos {
  tipo: TipoExencion;
  motivo: string;
  norma: string;
  vigenciaDesde: string;
  vigenciaHasta: string;
  regimen?: Regimen | null;
  tipoAtencion?: TipoAtencion | null;
  activo?: boolean;
}

const fecha = (d: Date) => d.toISOString().slice(0, 10);
const aFecha = (s: string) => new Date(`${s}T00:00:00Z`);

export function vistaExencion(e: Exencion) {
  return { ...e, vigenciaDesde: fecha(e.vigenciaDesde), vigenciaHasta: fecha(e.vigenciaHasta) };
}

@Injectable()
export class ExencionesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  listar() {
    return this.prisma.exencion
      .findMany({ orderBy: [{ vigenciaDesde: 'desc' }, { creadoEn: 'desc' }] })
      .then((filas) => filas.map(vistaExencion));
  }

  async crear(dto: ExencionDatos, actor: Actor) {
    this.validarFechas(dto.vigenciaDesde, dto.vigenciaHasta);
    const creada = await this.prisma.exencion.create({ data: this.campos(dto) });
    const vista = vistaExencion(creada);
    await this.registrar('crear', creada.id, actor, { despues: vista });
    return vista;
  }

  /** Exemptions are deactivated or corrected, never deleted. */
  async actualizar(id: string, cambios: Partial<ExencionDatos>, actor: Actor) {
    const actual = await this.prisma.exencion.findUnique({ where: { id } });
    if (!actual) throw new NotFoundException('Exención no encontrada.');
    const antes = vistaExencion(actual);
    const final = { ...antes, ...cambios } as ExencionDatos;
    this.validarFechas(final.vigenciaDesde, final.vigenciaHasta);
    const vista = vistaExencion(await this.prisma.exencion.update({ where: { id }, data: this.campos(final) }));
    await this.registrar('editar', id, actor, { antes, despues: vista });
    return vista;
  }

  /** The active exemption in force on the date that covers the regime and attention type, if any. */
  aplicable(regimen: Regimen, tipoAtencion: TipoAtencion, fechaAtencion: string) {
    const dia = aFecha(fechaAtencion);
    return this.prisma.exencion.findFirst({
      where: {
        activo: true,
        vigenciaDesde: { lte: dia },
        vigenciaHasta: { gte: dia },
        AND: [{ OR: [{ regimen: null }, { regimen }] }, { OR: [{ tipoAtencion: null }, { tipoAtencion }] }],
      },
      orderBy: { creadoEn: 'asc' },
    });
  }

  private campos(d: ExencionDatos) {
    return {
      tipo: d.tipo,
      motivo: d.motivo,
      norma: d.norma,
      vigenciaDesde: aFecha(d.vigenciaDesde),
      vigenciaHasta: aFecha(d.vigenciaHasta),
      regimen: d.regimen ?? null,
      tipoAtencion: d.tipoAtencion ?? null,
      activo: d.activo ?? true,
    };
  }

  private validarFechas(desde: string, hasta: string) {
    if (hasta < desde) throw new BadRequestException('La fecha final no puede ser anterior a la inicial.');
  }

  private registrar(accion: 'crear' | 'editar', id: string, actor: Actor, snapshot: { antes?: unknown; despues?: unknown }) {
    return this.audit.record({
      accion,
      entidad: 'exencion',
      entidadId: id,
      usuarioId: actor.usuarioId,
      sedeId: actor.sedeId,
      ip: actor.ip,
      userAgent: actor.userAgent,
      ...snapshot,
    });
  }
}
