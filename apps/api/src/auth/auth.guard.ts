import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { MESSAGES } from './auth.constants.js';
import {
  ALLOW_PENDING_MFA_SETUP,
  ALLOW_PENDING_PASSWORD_CHANGE,
  IS_PUBLIC,
  type AuthenticatedRequest,
} from './decorators.js';
import { SessionService } from './session.service.js';
import { SessionStore } from './session-store.js';
import type { AccessTokenClaims } from './tokens.js';

/**
 * Global guard. A valid signature is not enough: the session version and the
 * revocation list are checked in Redis on every request, so closing sessions
 * takes effect immediately instead of after the 15-minute token lifetime.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly store: SessionStore,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const [scheme, token] = (req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException(MESSAGES.notAuthenticated);

    let claims: AccessTokenClaims;
    try {
      claims = await this.jwt.verifyAsync<AccessTokenClaims>(token);
    } catch {
      throw new UnauthorizedException(MESSAGES.notAuthenticated);
    }

    const version = await this.sessions.currentVersion(claims.sub);
    if (version !== claims.ver || (await this.store.isRevoked(claims.sid))) {
      throw new UnauthorizedException(MESSAGES.notAuthenticated);
    }

    // Pending steps, in order: change the password first, then enroll 2FA.
    if (claims.pwd && !this.reflector.getAllAndOverride<boolean>(ALLOW_PENDING_PASSWORD_CHANGE, targets)) {
      throw new ForbiddenException(MESSAGES.passwordChangeRequired);
    }
    if (claims.mfa === 'setup' && !this.reflector.getAllAndOverride<boolean>(ALLOW_PENDING_MFA_SETUP, targets)) {
      throw new ForbiddenException(MESSAGES.mfaSetupRequired);
    }

    // A token obtained by a background refresh must not revive an idle session.
    if (!(await this.store.isActive(claims.sid))) {
      await this.sessions.revokeOne(claims.sid, 'inactividad');
      throw new UnauthorizedException(MESSAGES.sessionExpired);
    }

    await this.store.touch(claims.sid);
    req.auth = { usuarioId: claims.sub, sesionId: claims.sid };
    return true;
  }
}
