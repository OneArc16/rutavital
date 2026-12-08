import {
  BadRequestException,
  ConflictException,
  Injectable,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import argon2 from 'argon2';
import { AuditService } from '../audit/audit.service.js';
import type { Usuario } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  ACCESS_TOKEN_TTL,
  LOCKOUT_MS,
  MAX_FAILED_ATTEMPTS,
  MAX_SESSION_MS,
  MESSAGES,
  MFA_AUDIENCE,
  MFA_CHALLENGE_TTL,
  REFRESH_REUSE_GRACE_MS,
} from './auth.constants.js';
import { MfaService } from './mfa.service.js';
import { validatePassword } from './password-policy.js';
import { SessionService, type RequestMeta } from './session.service.js';
import { SessionStore } from './session-store.js';
import { generateRefreshToken, hashToken, type AccessTokenClaims, type MfaChallengeClaims } from './tokens.js';

export interface IssuedSession {
  accessToken: string;
  expiresIn: number;
  debeCambiarContrasena: boolean;
  configurar2fa: boolean;
  refreshToken: string;
  refreshExpires: Date;
}

/** Returned instead of a session when the user has 2FA active. */
export interface MfaChallenge {
  requiere2fa: true;
  desafio: string;
  expiresIn: number;
}

const HASH_OPTIONS = { type: argon2.argon2id } as const;

@Injectable()
export class AuthService implements OnModuleInit {
  /** Verified against for unknown users so response time does not reveal whether a user exists. */
  private dummyHash = '';

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly store: SessionStore,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly mfa: MfaService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.dummyHash = await argon2.hash(generateRefreshToken(), HASH_OPTIONS);
  }

  async login(usuario: string, password: string, meta: RequestMeta): Promise<IssuedSession | MfaChallenge> {
    const user = await this.prisma.usuario.findUnique({ where: { usuario } });
    const valid = await argon2.verify(user?.passwordHash ?? this.dummyHash, password);

    if (!user) {
      await this.audit.record({ accion: 'login_fallido', entidad: 'sesion', detalle: { usuario }, ...meta });
      throw new UnauthorizedException(MESSAGES.loginFailed);
    }

    const now = Date.now();
    const locked = user.bloqueadoHasta !== null && user.bloqueadoHasta.getTime() > now;
    if (locked || !user.activo) {
      await this.failedAudit(user, locked ? 'bloqueado' : 'inactivo', meta);
      throw new UnauthorizedException(MESSAGES.loginFailed);
    }

    if (!valid) {
      await this.registerFailure(user, 'contrasena', meta);
      throw new UnauthorizedException(MESSAGES.loginFailed);
    }

    // Password is right but the second factor is still missing: the failure
    // counter is not reset yet, so wrong codes keep counting toward lockout.
    if (user.totpActivo) {
      const claims: MfaChallengeClaims = { sub: user.id, ver: user.versionSesion };
      return {
        requiere2fa: true,
        desafio: await this.jwt.signAsync(claims, { audience: MFA_AUDIENCE, expiresIn: MFA_CHALLENGE_TTL }),
        expiresIn: MFA_CHALLENGE_TTL,
      };
    }

    return this.openSession(user, meta, {});
  }

  /** Second login step for users with 2FA active. */
  async loginWithMfa(desafio: string, codigo: string, meta: RequestMeta): Promise<IssuedSession> {
    let claims: MfaChallengeClaims;
    try {
      claims = await this.jwt.verifyAsync<MfaChallengeClaims>(desafio, { audience: MFA_AUDIENCE });
    } catch {
      throw new UnauthorizedException(MESSAGES.mfaChallengeExpired);
    }

    const user = await this.prisma.usuario.findUnique({ where: { id: claims.sub } });
    if (!user || user.versionSesion !== claims.ver) throw new UnauthorizedException(MESSAGES.mfaChallengeExpired);

    const locked = user.bloqueadoHasta !== null && user.bloqueadoHasta.getTime() > Date.now();
    if (locked || !user.activo) {
      await this.failedAudit(user, locked ? 'bloqueado' : 'inactivo', meta);
      throw new UnauthorizedException(MESSAGES.loginFailed);
    }

    if (!(await this.mfa.verifyLogin(user, codigo))) {
      await this.registerFailure(user, 'codigo_2fa', meta);
      throw new UnauthorizedException(MESSAGES.mfaInvalid);
    }

    return this.openSession(user, meta, { mfa: true });
  }

  private async openSession(user: Usuario, meta: RequestMeta, detalle: Record<string, unknown>) {
    const now = Date.now();
    await this.prisma.usuario.update({
      where: { id: user.id },
      data: { intentosFallidos: 0, bloqueadoHasta: null },
    });

    const refreshToken = generateRefreshToken();
    const sesion = await this.prisma.sesion.create({
      data: {
        usuarioId: user.id,
        refreshHash: hashToken(refreshToken),
        ip: meta.ip,
        userAgent: meta.userAgent,
        expira: new Date(now + MAX_SESSION_MS),
      },
    });
    await this.store.setVersion(user.id, user.versionSesion);
    await this.store.touch(sesion.id);
    await this.audit.record({
      accion: 'login_exitoso',
      entidad: 'sesion',
      entidadId: sesion.id,
      usuarioId: user.id,
      detalle: Object.keys(detalle).length > 0 ? detalle : undefined,
      ...meta,
    });

    return this.issue(user, sesion.id, refreshToken, sesion.expira);
  }

  async refresh(refreshToken: string | undefined): Promise<IssuedSession> {
    if (!refreshToken) throw new UnauthorizedException(MESSAGES.sessionExpired);
    const hash = hashToken(refreshToken);

    const sesion = await this.prisma.sesion.findUnique({ where: { refreshHash: hash }, include: { usuario: true } });
    if (!sesion) {
      await this.handleRotatedToken(hash);
      throw new UnauthorizedException(MESSAGES.sessionExpired);
    }
    if (sesion.revocada || !sesion.usuario.activo) throw new UnauthorizedException(MESSAGES.sessionExpired);

    if (sesion.expira.getTime() <= Date.now()) {
      await this.sessions.revokeOne(sesion.id, 'expirada');
      throw new UnauthorizedException(MESSAGES.sessionExpired);
    }
    if (!(await this.store.isActive(sesion.id))) {
      await this.sessions.revokeOne(sesion.id, 'inactividad');
      throw new UnauthorizedException(MESSAGES.sessionExpired);
    }

    const next = generateRefreshToken();
    const rotated = await this.prisma.sesion.updateMany({
      where: { id: sesion.id, refreshHash: hash, revocada: false },
      data: { refreshHash: hashToken(next), refreshHashAnterior: hash, ultimaActividad: new Date() },
    });
    if (rotated.count !== 1) throw new ConflictException(MESSAGES.refreshConflict);

    return this.issue(sesion.usuario, sesion.id, next, sesion.expira);
  }

  async logout(usuarioId: string, sesionId: string, meta: RequestMeta): Promise<void> {
    await this.sessions.revokeOne(sesionId, 'logout');
    await this.audit.record({ accion: 'logout', entidad: 'sesion', entidadId: sesionId, usuarioId, ...meta });
  }

  async changePassword(usuarioId: string, actual: string, nueva: string, meta: RequestMeta): Promise<void> {
    const user = await this.prisma.usuario.findUniqueOrThrow({ where: { id: usuarioId } });
    if (!(await argon2.verify(user.passwordHash, actual))) {
      throw new BadRequestException(MESSAGES.wrongCurrentPassword);
    }
    const errors = validatePassword(nueva, { usuario: user.usuario });
    if (errors.length > 0) throw new BadRequestException(errors);

    await this.prisma.usuario.update({
      where: { id: usuarioId },
      data: { passwordHash: await argon2.hash(nueva, HASH_OPTIONS), debeCambiarContrasena: false },
    });
    await this.audit.record({
      accion: 'editar',
      entidad: 'usuario',
      entidadId: usuarioId,
      usuarioId,
      detalle: { cambio: 'contrasena' },
      ...meta,
    });
    await this.sessions.revokeAll(usuarioId, 'cambio_contrasena', usuarioId, meta);
  }

  async profile(usuarioId: string) {
    return this.prisma.usuario.findUniqueOrThrow({
      where: { id: usuarioId },
      select: { id: true, usuario: true, email: true, nombres: true, apellidos: true },
    });
  }

  private async issue(
    user: Usuario,
    sesionId: string,
    refreshToken: string,
    refreshExpires: Date,
  ): Promise<IssuedSession> {
    const configurar2fa = !user.totpActivo && (await this.mfa.isRequired(user.id));
    const claims: AccessTokenClaims = { sub: user.id, sid: sesionId, ver: user.versionSesion };
    if (user.debeCambiarContrasena) claims.pwd = true;
    if (configurar2fa) claims.mfa = 'setup';
    return {
      accessToken: await this.jwt.signAsync(claims),
      expiresIn: ACCESS_TOKEN_TTL,
      debeCambiarContrasena: user.debeCambiarContrasena,
      configurar2fa,
      refreshToken,
      refreshExpires,
    };
  }

  /** An already-rotated token came back: two tabs racing, or a stolen token. */
  private async handleRotatedToken(hash: string): Promise<void> {
    const sesion = await this.prisma.sesion.findUnique({ where: { refreshHashAnterior: hash } });
    if (!sesion || sesion.revocada) return;
    if (Date.now() - sesion.ultimaActividad.getTime() < REFRESH_REUSE_GRACE_MS) {
      throw new ConflictException(MESSAGES.refreshConflict);
    }
    await this.sessions.revokeOne(sesion.id, 'reutilizacion_refresh');
    await this.audit.record({
      accion: 'revocacion',
      entidad: 'sesion',
      entidadId: sesion.id,
      usuarioId: sesion.usuarioId,
      detalle: { motivo: 'reutilizacion_refresh' },
    });
  }

  private async registerFailure(user: Usuario, motivo: string, meta: RequestMeta): Promise<void> {
    const { intentosFallidos } = await this.prisma.usuario.update({
      where: { id: user.id },
      data: { intentosFallidos: { increment: 1 } },
      select: { intentosFallidos: true },
    });
    await this.failedAudit(user, motivo, meta);

    if (intentosFallidos >= MAX_FAILED_ATTEMPTS) {
      const hasta = new Date(Date.now() + LOCKOUT_MS);
      await this.prisma.usuario.update({
        where: { id: user.id },
        data: { bloqueadoHasta: hasta, intentosFallidos: 0 },
      });
      await this.audit.record({
        accion: 'bloqueo',
        entidad: 'usuario',
        entidadId: user.id,
        usuarioId: user.id,
        detalle: { hasta: hasta.toISOString(), intentos: intentosFallidos },
        ...meta,
      });
    }
  }

  private failedAudit(user: Usuario, motivo: string, meta: RequestMeta) {
    return this.audit.record({
      accion: 'login_fallido',
      entidad: 'sesion',
      usuarioId: user.id,
      detalle: { usuario: user.usuario, motivo },
      ...meta,
    });
  }
}
