import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AccessService } from '../access/access.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { RequestMeta } from '../auth/session.service.js';
import { Prisma, type ModalidadContrato, type Regimen } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface Actor extends RequestMeta {
  usuarioId: string;
  sedeId?: string;
}

export interface ContratoDatos {
  epsCodigo: string;
  numero: string;
  cucon: string;
  modalidad: ModalidadContrato;
  regimen: Regimen;
  fechaInicio: string;
  fechaFin: string;
  valorMensual?: number | null;
  activo?: boolean;
  sedes: string[];
  servicios: string[];
}

export const MENSAJES_CONTRATO = {
  noEncontrado: 'Contrato no encontrado.',
  duplicado: 'Ya existe un contrato con ese número para esa EPS.',
  fechas: 'La fecha final no puede ser anterior a la inicial.',
  eps: 'La EPS no existe o no está vigente.',
  cups: (c: string) => `CUPS desconocido: ${c}.`,
  sedeAjena: 'No puede vincular contratos a una sede que no administra.',
} as const;

const INCLUDE = {
  sedes: { select: { sedeId: true } },
  servicios: { select: { codigoCups: true }, orderBy: { codigoCups: 'asc' } },
} satisfies Prisma.ContratoInclude;

type ContratoCompleto = Prisma.ContratoGetPayload<{ include: typeof INCLUDE }>;

const fecha = (d: Date) => d.toISOString().slice(0, 10);
const aFecha = (s: string) => new Date(`${s}T00:00:00Z`);

export function vistaContrato(c: ContratoCompleto) {
  const { sedes, servicios, fechaInicio, fechaFin, valorMensual, ...resto } = c;
  return {
    ...resto,
    fechaInicio: fecha(fechaInicio),
    fechaFin: fecha(fechaFin),
    valorMensual: valorMensual === null ? null : Number(valorMensual),
    sedes: sedes.map((s) => s.sedeId),
    servicios: servicios.map((s) => s.codigoCups),
  };
}

@Injectable()
export class ContratosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  /** Contracts in force for an EPS, regime, sede and date: the candidates offered at activation. */
  async vigentes(epsCodigo: string | null, regimen: Regimen, sedeId: string, fechaAtencion: string) {
    if (!epsCodigo) return [];
    const dia = aFecha(fechaAtencion);
    const filas = await this.prisma.contrato.findMany({
      where: {
        epsCodigo,
        regimen,
        activo: true,
        fechaInicio: { lte: dia },
        fechaFin: { gte: dia },
        sedes: { some: { sedeId } },
      },
      include: INCLUDE,
      orderBy: { numero: 'asc' },
    });
    return filas.map(vistaContrato);
  }

  async listar(actor: Actor) {
    const administradas = [...(await this.access.sedesConPermiso(actor.usuarioId, 'contrato.gestionar'))];
    const filas = await this.prisma.contrato.findMany({
      where: { sedes: { some: { sedeId: { in: administradas } } } },
      include: INCLUDE,
      orderBy: [{ epsCodigo: 'asc' }, { numero: 'asc' }],
    });
    return filas.map(vistaContrato);
  }

  async crear(dto: ContratoDatos, actor: Actor) {
    await this.validar(dto, actor);
    let creado: ContratoCompleto;
    try {
      creado = await this.prisma.contrato.create({
        data: {
          ...this.campos(dto),
          sedes: { create: dto.sedes.map((sedeId) => ({ sedeId })) },
          servicios: { create: dto.servicios.map((codigoCups) => ({ codigoCups })) },
        },
        include: INCLUDE,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException(MENSAJES_CONTRATO.duplicado);
      }
      throw error;
    }
    const vista = vistaContrato(creado);
    await this.registrar('crear', creado.id, actor, { despues: vista });
    return vista;
  }

  async actualizar(id: string, cambios: Partial<ContratoDatos>, actor: Actor) {
    const actual = await this.obtener(id);
    const antes = vistaContrato(actual);
    await this.exigirSedesAdministradas(antes.sedes, actor);
    const final: ContratoDatos = { ...antes, ...cambios, valorMensual: cambios.valorMensual ?? antes.valorMensual };
    await this.validar(final, actor);

    const actualizado = await this.prisma.$transaction(async (tx) => {
      if (cambios.sedes) {
        await tx.contratoSede.deleteMany({ where: { contratoId: id } });
        await tx.contratoSede.createMany({ data: cambios.sedes.map((sedeId) => ({ contratoId: id, sedeId })) });
      }
      if (cambios.servicios) {
        await tx.contratoServicio.deleteMany({ where: { contratoId: id } });
        await tx.contratoServicio.createMany({ data: cambios.servicios.map((codigoCups) => ({ contratoId: id, codigoCups })) });
      }
      return tx.contrato.update({ where: { id }, data: this.campos(final), include: INCLUDE });
    });
    const vista = vistaContrato(actualizado);
    await this.registrar('editar', id, actor, { antes, despues: vista });
    return vista;
  }

  private campos(d: ContratoDatos) {
    return {
      epsCodigo: d.epsCodigo,
      numero: d.numero,
      cucon: d.cucon,
      modalidad: d.modalidad,
      regimen: d.regimen,
      fechaInicio: aFecha(d.fechaInicio),
      fechaFin: aFecha(d.fechaFin),
      valorMensual: d.valorMensual ?? null,
      activo: d.activo ?? true,
    };
  }

  private async obtener(id: string): Promise<ContratoCompleto> {
    const c = await this.prisma.contrato.findUnique({ where: { id }, include: INCLUDE });
    if (!c) throw new NotFoundException(MENSAJES_CONTRATO.noEncontrado);
    return c;
  }

  private async validar(dto: ContratoDatos, actor: Actor) {
    if (dto.fechaFin < dto.fechaInicio) throw new BadRequestException(MENSAJES_CONTRATO.fechas);
    const errores: string[] = [];
    if (!(await this.prisma.catalogoEps.findFirst({ where: { codigo: dto.epsCodigo, activo: true } }))) {
      errores.push(MENSAJES_CONTRATO.eps);
    }
    const cups = await this.prisma.catalogoCups.findMany({ where: { codigo: { in: dto.servicios } }, select: { codigo: true } });
    for (const c of dto.servicios) if (!cups.some((x) => x.codigo === c)) errores.push(MENSAJES_CONTRATO.cups(c));
    if (errores.length > 0) throw new BadRequestException(errores);
    await this.exigirSedesAdministradas(dto.sedes, actor);
  }

  private async exigirSedesAdministradas(sedes: string[], actor: Actor) {
    const administradas = await this.access.sedesConPermiso(actor.usuarioId, 'contrato.gestionar');
    if (sedes.some((s) => !administradas.has(s))) throw new ForbiddenException(MENSAJES_CONTRATO.sedeAjena);
  }

  private registrar(accion: 'crear' | 'editar', id: string, actor: Actor, snapshot: { antes?: unknown; despues?: unknown }) {
    return this.audit.record({
      accion,
      entidad: 'contrato',
      entidadId: id,
      usuarioId: actor.usuarioId,
      sedeId: actor.sedeId,
      ip: actor.ip,
      userAgent: actor.userAgent,
      ...snapshot,
    });
  }
}
