import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import argon2 from 'argon2';
import { randomBytes } from 'node:crypto';
import { AccessService } from '../access/access.service.js';
import { AuditService } from '../audit/audit.service.js';
import { SessionService, type RequestMeta } from '../auth/session.service.js';
import { Prisma, type Profesion } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface Asignacion {
  rol: string;
  sedeId: string;
}

export interface Actor extends RequestMeta {
  usuarioId: string;
  sedeId?: string;
}

export const MENSAJES_USUARIO = {
  duplicado: 'El usuario o el correo ya existe.',
  noEncontrado: 'Usuario no encontrado.',
  sedeNoAdministrada: 'No puede asignar roles en una sede que no administra.',
  propio: 'No puede aplicar esta acción a su propio usuario.',
  asignacionExiste: 'El usuario ya tiene ese rol en esa sede.',
  asignacionNoExiste: 'El usuario no tiene ese rol en esa sede.',
  ultimoAdministrador: 'Debe quedar al menos un administrador activo.',
  fueraDeAlcance: 'No puede administrar usuarios de una sede que no administra.',
  rethusDuplicado: 'Ese registro ReTHUS ya pertenece a otro profesional.',
  rolDesconocido: (rol: string) => `Rol desconocido: ${rol}.`,
} as const;

const SELECT = {
  id: true,
  usuario: true,
  email: true,
  nombres: true,
  apellidos: true,
  activo: true,
  totpActivo: true,
  debeCambiarContrasena: true,
  bloqueadoHasta: true,
  creadoEn: true,
  asignaciones: {
    select: { sedeId: true, rol: { select: { codigo: true } }, sede: { select: { nombre: true } } },
    orderBy: [{ sede: { nombre: 'asc' } }, { rol: { codigo: 'asc' } }],
  },
} satisfies Prisma.UsuarioSelect;

type UsuarioVista = Prisma.UsuarioGetPayload<{ select: typeof SELECT }>;

/** Public shape: never includes hashes or TOTP secrets. */
export function vistaUsuario(u: UsuarioVista) {
  const { asignaciones, ...resto } = u;
  return {
    ...resto,
    asignaciones: asignaciones.map((a) => ({ rol: a.rol.codigo, sedeId: a.sedeId, sede: a.sede.nombre })),
  };
}

/** 16 random characters: meets the password policy and is only shown once. */
export function contrasenaTemporal(): string {
  return randomBytes(12).toString('base64url');
}

/** Serializes every change to who is an active administrador (and the bootstrap). */
export const ADMIN_ROSTER_LOCK = 734_280_001;

type Tx = Prisma.TransactionClient;

export function esDuplicado(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

@Injectable()
export class UsuariosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly sessions: SessionService,
  ) {}

  /** Deactivation is how users leave: never deleted, so what they signed stays traceable. */
  async desactivar(id: string, actor: Actor) {
    this.noPropio(id, actor);
    await this.exigirAlcance(id, actor, 'usuario.desactivar');
    await this.prisma.$transaction(async (tx) => {
      await bloquearAdministradores(tx);
      await this.exigirOtroAdministrador(tx, { usuarioId: id });
      await tx.usuario.update({ where: { id }, data: { activo: false } });
    });
    await this.registrar('editar', id, actor, { antes: { activo: true }, despues: { activo: false } });
    await this.sessions.revokeAll(id, 'usuario_desactivado', actor.usuarioId, actor);
    return vistaUsuario(await this.obtener(id));
  }

  async activar(id: string, actor: Actor) {
    await this.exigirAlcance(id, actor, 'usuario.desactivar');
    await this.prisma.usuario.update({ where: { id }, data: { activo: true } });
    await this.registrar('editar', id, actor, { antes: { activo: false }, despues: { activo: true } });
    return vistaUsuario(await this.obtener(id));
  }

  /** New temporary password (forced change), unlocks the account and closes every session. */
  async restablecerContrasena(id: string, actor: Actor) {
    this.noPropio(id, actor);
    await this.exigirAlcance(id, actor, 'usuario.editar');
    const temporal = contrasenaTemporal();
    await this.prisma.usuario.update({
      where: { id },
      data: {
        passwordHash: await argon2.hash(temporal, { type: argon2.argon2id }),
        debeCambiarContrasena: true,
        intentosFallidos: 0,
        bloqueadoHasta: null,
      },
    });
    await this.registrar('editar', id, actor, { detalle: { cambio: 'contrasena_restablecida' } });
    await this.sessions.revokeAll(id, 'contrasena_restablecida', actor.usuarioId, actor);
    return { contrasenaTemporal: temporal };
  }

  /**
   * Clears the second factor and also issues a temporary password: whoever
   * enrolls the new authenticator must first prove they received it, so a
   * leaked old password is not enough to take over the account.
   */
  async restablecer2fa(id: string, actor: Actor) {
    this.noPropio(id, actor);
    await this.exigirAlcance(id, actor, 'usuario.editar');
    const temporal = contrasenaTemporal();
    await this.prisma.usuario.update({
      where: { id },
      data: {
        totpActivo: false,
        totpSecretCifrado: null,
        totpUltimoPaso: null,
        passwordHash: await argon2.hash(temporal, { type: argon2.argon2id }),
        debeCambiarContrasena: true,
        intentosFallidos: 0,
        bloqueadoHasta: null,
      },
    });
    await this.registrar('editar', id, actor, { detalle: { cambio: '2fa_restablecido' } });
    await this.sessions.revokeAll(id, 'reinicio_2fa', actor.usuarioId, actor);
    return { contrasenaTemporal: temporal };
  }

  /** One professional record per user (ReTHUS, profession); required to be assigned attentions and to sign. */
  async registrarProfesional(
    id: string,
    dto: { registroRethus: string; profesion: Profesion; especialidad?: string; activo?: boolean },
    actor: Actor,
  ) {
    await this.exigirAlcance(id, actor, 'usuario.editar');
    const antes = await this.prisma.profesional.findUnique({ where: { usuarioId: id } });
    const datos = {
      registroRethus: dto.registroRethus,
      profesion: dto.profesion,
      especialidad: dto.especialidad ?? null,
      activo: dto.activo ?? true,
    };
    let profesional;
    try {
      profesional = await this.prisma.profesional.upsert({
        where: { usuarioId: id },
        create: { usuarioId: id, ...datos },
        update: datos,
      });
    } catch (error) {
      if (esDuplicado(error)) throw new ConflictException(MENSAJES_USUARIO.rethusDuplicado);
      throw error;
    }
    await this.audit.record({
      accion: antes ? 'editar' : 'crear',
      entidad: 'profesional',
      entidadId: profesional.id,
      usuarioId: actor.usuarioId,
      sedeId: actor.sedeId,
      ip: actor.ip,
      userAgent: actor.userAgent,
      antes: antes ? { ...datosDe(antes) } : undefined,
      despues: datos,
    });
    return profesional;
  }

  /** Assignments change what a user may do: their sessions close so the change applies at once. */
  async agregarAsignacion(id: string, asignacion: Asignacion, actor: Actor) {
    // Includes clinical roles: an administrador never grants themselves clinical access.
    this.noPropio(id, actor);
    await this.obtener(id);
    const [fila] = await this.resolverAsignaciones([asignacion], actor);
    try {
      await this.prisma.usuarioRolSede.create({ data: { usuarioId: id, ...fila } });
    } catch (error) {
      if (esDuplicado(error)) throw new ConflictException(MENSAJES_USUARIO.asignacionExiste);
      throw error;
    }
    await this.registrar('editar', id, actor, { despues: { asignacionAgregada: asignacion } });
    await this.sessions.revokeAll(id, 'cambio_rol_sede', actor.usuarioId, actor);
    return vistaUsuario(await this.obtener(id));
  }

  async retirarAsignacion(id: string, asignacion: Asignacion, actor: Actor) {
    await this.obtener(id);
    const [fila] = await this.resolverAsignaciones([asignacion], actor);
    const existente = await this.prisma.usuarioRolSede.findUnique({
      where: { usuarioId_rolId_sedeId: { usuarioId: id, ...fila } },
    });
    if (!existente) throw new NotFoundException(MENSAJES_USUARIO.asignacionNoExiste);

    await this.prisma.$transaction(async (tx) => {
      await bloquearAdministradores(tx);
      if (asignacion.rol === 'administrador') await this.exigirOtroAdministrador(tx, { asignacionId: existente.id });
      await tx.usuarioRolSede.delete({ where: { id: existente.id } });
    });
    await this.registrar('editar', id, actor, { despues: { asignacionRetirada: asignacion } });
    await this.sessions.revokeAll(id, 'cambio_rol_sede', actor.usuarioId, actor);
    return vistaUsuario(await this.obtener(id));
  }

  /**
   * Refuses a change that would leave no active user holding the
   * administrador role in an active sede (nobody could manage users again).
   */
  private async exigirOtroAdministrador(tx: Tx, excluir: { usuarioId?: string; asignacionId?: string }) {
    const afectado = excluir.usuarioId
      ? await tx.usuarioRolSede.count({ where: { usuarioId: excluir.usuarioId, rol: { codigo: 'administrador' } } })
      : 1;
    if (afectado === 0) return;
    const restantes = await tx.usuarioRolSede.count({
      where: {
        rol: { codigo: 'administrador' },
        sede: { activa: true },
        usuario: { activo: true },
        ...(excluir.usuarioId ? { usuarioId: { not: excluir.usuarioId } } : {}),
        ...(excluir.asignacionId ? { id: { not: excluir.asignacionId } } : {}),
      },
    });
    if (restantes === 0) throw new ConflictException(MENSAJES_USUARIO.ultimoAdministrador);
  }

  /**
   * An account action reaches only the sedes where the actor holds the
   * permission it requires: every sede the target works in must be one of them
   * (users without a sede yet are reachable). Same rule as role assignment:
   * sede A cannot act on sede B.
   */
  private async exigirAlcance(id: string, actor: Actor, permiso: string): Promise<void> {
    const target = await this.obtener(id);
    const administradas = await this.access.sedesConPermiso(actor.usuarioId, permiso);
    if (target.asignaciones.some((a) => !administradas.has(a.sedeId))) {
      throw new ForbiddenException(MENSAJES_USUARIO.fueraDeAlcance);
    }
  }

  private noPropio(id: string, actor: Actor) {
    if (id === actor.usuarioId) throw new BadRequestException(MENSAJES_USUARIO.propio);
  }

  async crear(
    dto: { usuario: string; email: string; nombres: string; apellidos: string; asignaciones: Asignacion[] },
    actor: Actor,
  ) {
    const filas = await this.resolverAsignaciones(dto.asignaciones, actor);
    const temporal = contrasenaTemporal();
    let creado: UsuarioVista;
    try {
      creado = await this.prisma.usuario.create({
        data: {
          usuario: dto.usuario,
          email: dto.email,
          nombres: dto.nombres,
          apellidos: dto.apellidos,
          passwordHash: await argon2.hash(temporal, { type: argon2.argon2id }),
          debeCambiarContrasena: true,
          asignaciones: { create: filas },
        },
        select: SELECT,
      });
    } catch (error) {
      if (esDuplicado(error)) throw new ConflictException(MENSAJES_USUARIO.duplicado);
      throw error;
    }
    const vista = vistaUsuario(creado);
    await this.registrar('crear', creado.id, actor, { despues: { ...dto, asignaciones: vista.asignaciones } });
    return { ...vista, contrasenaTemporal: temporal };
  }

  /** Users working in a sede where the actor may edit users, plus users without any sede yet. */
  async listar(actor: Actor) {
    const administradas = [...(await this.access.sedesConPermiso(actor.usuarioId, 'usuario.editar'))];
    const usuarios = await this.prisma.usuario.findMany({
      where: { OR: [{ asignaciones: { none: {} } }, { asignaciones: { some: { sedeId: { in: administradas } } } }] },
      select: SELECT,
      orderBy: [{ apellidos: 'asc' }, { nombres: 'asc' }],
    });
    return usuarios.map(vistaUsuario);
  }

  async actualizar(id: string, dto: { nombres?: string; apellidos?: string; email?: string }, actor: Actor) {
    await this.exigirAlcance(id, actor, 'usuario.editar');
    const actual = await this.obtener(id);
    const cambios = Object.fromEntries(
      Object.entries(dto).filter(([k, v]) => v !== undefined && actual[k as keyof typeof dto] !== v),
    );
    if (Object.keys(cambios).length === 0) return vistaUsuario(actual);
    let actualizado: UsuarioVista;
    try {
      actualizado = await this.prisma.usuario.update({ where: { id }, data: cambios, select: SELECT });
    } catch (error) {
      if (esDuplicado(error)) throw new ConflictException(MENSAJES_USUARIO.duplicado);
      throw error;
    }
    await this.registrar('editar', id, actor, {
      antes: Object.fromEntries(Object.keys(cambios).map((k) => [k, actual[k as keyof typeof dto]])),
      despues: cambios,
    });
    return vistaUsuario(actualizado);
  }

  async obtener(id: string): Promise<UsuarioVista> {
    const u = await this.prisma.usuario.findUnique({ where: { id }, select: SELECT });
    if (!u) throw new NotFoundException(MENSAJES_USUARIO.noEncontrado);
    return u;
  }

  /**
   * Maps role codes to ids and checks the acting administrator manages roles
   * in every target sede: an admin of sede A cannot grant access to sede B.
   */
  async resolverAsignaciones(asignaciones: Asignacion[], actor: Actor) {
    const codigos = [...new Set(asignaciones.map((a) => a.rol))];
    const roles = await this.prisma.rol.findMany({ where: { codigo: { in: codigos } } });
    const desconocidos = codigos.filter((c) => !roles.some((r) => r.codigo === c));
    if (desconocidos.length > 0) throw new BadRequestException(desconocidos.map(MENSAJES_USUARIO.rolDesconocido));

    const gestionadas = await this.access.sedesConPermiso(actor.usuarioId, 'rol.gestionar');
    for (const sedeId of new Set(asignaciones.map((a) => a.sedeId))) {
      if (!gestionadas.has(sedeId)) throw new ForbiddenException(MENSAJES_USUARIO.sedeNoAdministrada);
    }
    const unicas = new Map(asignaciones.map((a) => [`${a.rol}:${a.sedeId}`, a]));
    return [...unicas.values()].map((a) => ({ rolId: roles.find((r) => r.codigo === a.rol)!.id, sedeId: a.sedeId }));
  }

  registrar(
    accion: 'crear' | 'editar',
    usuarioAfectado: string,
    actor: Actor,
    snapshot: { antes?: unknown; despues?: unknown; detalle?: unknown } = {},
  ) {
    return this.audit.record({
      accion,
      entidad: 'usuario',
      entidadId: usuarioAfectado,
      usuarioId: actor.usuarioId,
      sedeId: actor.sedeId,
      ip: actor.ip,
      userAgent: actor.userAgent,
      ...snapshot,
    });
  }
}

export async function bloquearAdministradores(tx: Tx): Promise<void> {
  // pg_advisory_xact_lock returns void, which Prisma cannot deserialize: cast it.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(${ADMIN_ROSTER_LOCK}::bigint)::text`;
}

function datosDe(p: { registroRethus: string; profesion: string; especialidad: string | null; activo: boolean }) {
  return { registroRethus: p.registroRethus, profesion: p.profesion, especialidad: p.especialidad, activo: p.activo };
}
