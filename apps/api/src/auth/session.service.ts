import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SessionStore } from './session-store.js';

export type RevocationReason =
  | 'logout'
  | 'inactividad'
  | 'expirada'
  | 'reutilizacion_refresh'
  | 'cambio_contrasena'
  | 'usuario_desactivado'
  | 'cambio_rol_sede'
  | 'reinicio_2fa'
  | 'activacion_2fa'
  | 'contrasena_restablecida';

export interface RequestMeta {
  ip?: string;
  userAgent?: string;
}

@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly store: SessionStore,
    private readonly audit: AuditService,
  ) {}

  /** Revokes a single session (logout, inactivity, expiry, token reuse). */
  async revokeOne(sesionId: string, motivo: RevocationReason): Promise<void> {
    await this.prisma.sesion.updateMany({
      where: { id: sesionId, revocada: false },
      data: { revocada: true, revocadaEn: new Date(), motivoRevocacion: motivo },
    });
    await this.store.revoke([sesionId]);
  }

  /**
   * Closes every session of a user at once: bumps `version_sesion` so all
   * access tokens fail on the next request, and revokes all refresh tokens.
   * Used for password change, deactivation, role/sede change and 2FA reset.
   */
  async revokeAll(usuarioId: string, motivo: RevocationReason, actorId: string | null, meta: RequestMeta = {}) {
    const { version, sesionIds } = await this.prisma.$transaction(async (tx) => {
      const open = await tx.sesion.findMany({ where: { usuarioId, revocada: false }, select: { id: true } });
      await tx.sesion.updateMany({
        where: { usuarioId, revocada: false },
        data: { revocada: true, revocadaEn: new Date(), motivoRevocacion: motivo },
      });
      const user = await tx.usuario.update({
        where: { id: usuarioId },
        data: { versionSesion: { increment: 1 } },
        select: { versionSesion: true },
      });
      return { version: user.versionSesion, sesionIds: open.map((s) => s.id) };
    });

    await this.store.setVersion(usuarioId, version);
    await this.store.revoke(sesionIds);
    await this.audit.record({
      accion: 'revocacion',
      entidad: 'usuario',
      entidadId: usuarioId,
      usuarioId: actorId,
      detalle: { motivo, sesiones: sesionIds.length, usuarioAfectado: usuarioId },
      ...meta,
    });
  }

  /** Current session version; Redis first, database as the fallback after a Redis restart. */
  async currentVersion(usuarioId: string): Promise<number | null> {
    const cached = await this.store.getVersion(usuarioId);
    if (cached !== null) return cached;
    const user = await this.prisma.usuario.findUnique({ where: { id: usuarioId }, select: { versionSesion: true } });
    if (!user) return null;
    await this.store.setVersion(usuarioId, user.versionSesion);
    return user.versionSesion;
  }
}
