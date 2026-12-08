import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

export const IS_PUBLIC = 'auth:isPublic';
export const ALLOW_PENDING_PASSWORD_CHANGE = 'auth:allowPendingPasswordChange';

/** Route needs no access token. Every other route does (global guard). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const ALLOW_PENDING_MFA_SETUP = 'auth:allowPendingMfaSetup';

/** Route stays reachable while the user must still change the password. */
export const AllowPendingPasswordChange = () => SetMetadata(ALLOW_PENDING_PASSWORD_CHANGE, true);

/** Route stays reachable while a user who requires 2FA has not enrolled yet. */
export const AllowPendingMfaSetup = () => SetMetadata(ALLOW_PENDING_MFA_SETUP, true);

export interface AuthContext {
  usuarioId: string;
  sesionId: string;
  /** Set by PermissionsGuard on routes that require permissions. */
  sedeId?: string;
  permisos?: Set<string>;
}

export interface AuthenticatedRequest extends Request {
  auth?: AuthContext;
}

export const CurrentAuth = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthContext => {
  const auth = ctx.switchToHttp().getRequest<AuthenticatedRequest>().auth;
  if (!auth) throw new Error('CurrentAuth used on a public route');
  return auth;
});

export function requestMeta(req: Request) {
  return { ip: req.ip, userAgent: req.headers['user-agent'] };
}
