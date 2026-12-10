import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  edadEnAnios,
  esMenorDeEdad,
  hoyEnBogota,
  reglasPaciente,
  type Acompanante as NuevoAcompanante,
  type ActualizarPaciente,
  type CrearPaciente,
} from '@rutavital/shared';
import { AuditService } from '../audit/audit.service.js';
import type { RequestMeta } from '../auth/session.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface Actor extends RequestMeta {
  usuarioId: string;
  sedeId?: string;
}

const MENSAJES = {
  duplicado: 'Ya existe un paciente con ese documento.',
  noEncontrado: 'Paciente no encontrado.',
  tipoDoc: 'El tipo de documento no existe o no está vigente.',
  municipio: 'El municipio no existe en DIVIPOLA o no está vigente.',
  eps: 'La EPS no existe o no está vigente.',
} as const;

const INCLUDE = {
  eps: { select: { codigo: true, nombre: true } },
  municipio: { select: { codigo: true, nombre: true, departamentoNombre: true } },
  acompanantes: { where: { activo: true }, orderBy: { creadoEn: 'asc' } },
} satisfies Prisma.PacienteInclude;

type PacienteCompleto = Prisma.PacienteGetPayload<{ include: typeof INCLUDE }>;

const fecha = (d: Date) => d.toISOString().slice(0, 10);
const aFecha = (s: string) => new Date(`${s}T00:00:00Z`);

function vista(p: PacienteCompleto) {
  const fechaNacimiento = fecha(p.fechaNacimiento);
  const { creadoPorId: _c, autorizacionDatosEn, eps, municipio, acompanantes, ...resto } = p;
  return {
    ...resto,
    fechaNacimiento,
    edad: edadEnAnios(fechaNacimiento, hoyEnBogota()),
    esMenor: esMenorDeEdad(fechaNacimiento),
    autorizacionDatosEn,
    eps,
    municipio,
    acompanantes: acompanantes.map(({ id, nombre, parentesco, documento, telefono }) => ({
      id,
      nombre,
      parentesco,
      documento,
      telefono,
    })),
  };
}

/** Comparable snapshot of the editable fields, for audit diffs. */
function editable(p: PacienteCompleto): Record<string, unknown> {
  return {
    tipoDoc: p.tipoDoc,
    numDoc: p.numDoc,
    primerApellido: p.primerApellido,
    segundoApellido: p.segundoApellido,
    primerNombre: p.primerNombre,
    segundoNombre: p.segundoNombre,
    fechaNacimiento: fecha(p.fechaNacimiento),
    sexoBiologico: p.sexoBiologico,
    identidadGenero: p.identidadGenero,
    regimen: p.regimen,
    tipoAfiliado: p.tipoAfiliado,
    rangoIngreso: p.rangoIngreso,
    epsCodigo: p.epsCodigo,
    etnia: p.etnia,
    discapacidad: p.discapacidad,
    municipioDivipola: p.municipioDivipola,
    zona: p.zona,
    telefono: p.telefono,
    email: p.email,
    direccion: p.direccion,
  };
}

function esDuplicado(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/** Patients belong to the institution (S1): not scoped by sede, but every action is audited with it. */
@Injectable()
export class PacientesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async crear(dto: CrearPaciente, actor: Actor) {
    await this.validarCatalogos(dto);
    const { autorizaTratamientoDatos: _a, acompanantes, fechaNacimiento, ...datos } = dto;
    let creado: PacienteCompleto;
    try {
      creado = await this.prisma.paciente.create({
        data: {
          ...datos,
          fechaNacimiento: aFecha(fechaNacimiento),
          autorizacionDatosEn: new Date(),
          creadoPorId: actor.usuarioId,
          acompanantes: { create: acompanantes },
        },
        include: INCLUDE,
      });
    } catch (error) {
      if (esDuplicado(error)) throw new ConflictException(MENSAJES.duplicado);
      throw error;
    }
    await this.registrar('crear', creado.id, actor, { despues: editable(creado) });
    return vista(creado);
  }

  async buscar(tipoDoc: string, numDoc: string, actor: Actor) {
    const p = await this.prisma.paciente.findUnique({ where: { tipoDoc_numDoc: { tipoDoc, numDoc } }, include: INCLUDE });
    if (!p) throw new NotFoundException(MENSAJES.noEncontrado);
    await this.registrar('ver', p.id, actor);
    return vista(p);
  }

  async actualizar(id: string, dto: ActualizarPaciente, actor: Actor) {
    const actual = await this.obtener(id);
    const antes = editable(actual);
    const cambios = Object.fromEntries(
      Object.entries(dto).filter(([k, v]) => v !== undefined && antes[k] !== v),
    ) as ActualizarPaciente;
    if (Object.keys(cambios).length === 0) return vista(actual);

    const final = { ...antes, ...cambios } as { regimen: string; epsCodigo: string | null; fechaNacimiento: string };
    this.exigirReglas(final, actual.acompanantes.length);
    await this.validarCatalogos(cambios);

    let actualizado: PacienteCompleto;
    try {
      const { fechaNacimiento, ...resto } = cambios;
      actualizado = await this.prisma.paciente.update({
        where: { id },
        data: { ...resto, ...(fechaNacimiento ? { fechaNacimiento: aFecha(fechaNacimiento) } : {}) },
        include: INCLUDE,
      });
    } catch (error) {
      if (esDuplicado(error)) throw new ConflictException(MENSAJES.duplicado);
      throw error;
    }
    await this.registrar('editar', id, actor, {
      antes: Object.fromEntries(Object.keys(cambios).map((k) => [k, antes[k]])),
      despues: cambios,
    });
    return vista(actualizado);
  }

  async agregarAcompanante(id: string, dto: NuevoAcompanante, actor: Actor) {
    await this.obtener(id);
    const nuevo = await this.prisma.acompanante.create({ data: { ...dto, pacienteId: id } });
    await this.registrar('editar', id, actor, { despues: { acompananteAgregado: nuevo.id } });
    return vista(await this.obtener(id));
  }

  async desactivarAcompanante(id: string, acompananteId: string, actor: Actor) {
    const actual = await this.obtener(id);
    if (!actual.acompanantes.some((a) => a.id === acompananteId)) throw new NotFoundException('Acompañante no encontrado.');
    const final = { regimen: actual.regimen, epsCodigo: actual.epsCodigo, fechaNacimiento: fecha(actual.fechaNacimiento) };
    this.exigirReglas(final, actual.acompanantes.length - 1);

    await this.prisma.acompanante.update({ where: { id: acompananteId }, data: { activo: false } });
    await this.registrar('editar', id, actor, { despues: { acompananteDesactivado: acompananteId } });
    return vista(await this.obtener(id));
  }

  private async obtener(id: string): Promise<PacienteCompleto> {
    const p = await this.prisma.paciente.findUnique({ where: { id }, include: INCLUDE });
    if (!p) throw new NotFoundException(MENSAJES.noEncontrado);
    return p;
  }

  private exigirReglas(final: { regimen: string; epsCodigo?: string | null; fechaNacimiento: string }, acompanantes: number) {
    const fallas = reglasPaciente(final, acompanantes);
    if (fallas.length > 0) throw new BadRequestException(fallas.map((f) => f.mensaje));
  }

  /** Codes must exist and be in force in the official catalogs (S6). */
  private async validarCatalogos(dto: { tipoDoc?: string; municipioDivipola?: string; epsCodigo?: string | null }) {
    const errores: string[] = [];
    const vigente = { activo: true };
    if (dto.tipoDoc && !(await this.prisma.catalogoTipoDocumento.findFirst({ where: { codigo: dto.tipoDoc, ...vigente } }))) {
      errores.push(MENSAJES.tipoDoc);
    }
    if (
      dto.municipioDivipola &&
      !(await this.prisma.catalogoDivipola.findFirst({ where: { codigo: dto.municipioDivipola, ...vigente } }))
    ) {
      errores.push(MENSAJES.municipio);
    }
    if (dto.epsCodigo && !(await this.prisma.catalogoEps.findFirst({ where: { codigo: dto.epsCodigo, ...vigente } }))) {
      errores.push(MENSAJES.eps);
    }
    if (errores.length > 0) throw new BadRequestException(errores);
  }

  private registrar(
    accion: 'crear' | 'ver' | 'editar',
    pacienteId: string,
    actor: Actor,
    snapshot: { antes?: unknown; despues?: unknown } = {},
  ) {
    return this.audit.record({
      accion,
      entidad: 'paciente',
      entidadId: pacienteId,
      usuarioId: actor.usuarioId,
      sedeId: actor.sedeId,
      ip: actor.ip,
      userAgent: actor.userAgent,
      ...snapshot,
    });
  }
}
