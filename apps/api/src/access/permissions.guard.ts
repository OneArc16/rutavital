import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../auth/decorators.js';
import { AccessService } from './access.service.js';
import type { Permission } from './role-permissions.js';

export const REQUIRED_PERMISSIONS = 'access:requiredPermissions';
export const SEDE_HEADER = 'x-sede-id';

/** The route requires every listed permission in the active sede (header `x-sede-id`). */
export const RequirePermissions = (...permisos: Permission[]) => SetMetadata(REQUIRED_PERMISSIONS, permisos);

export const ACCESS_MESSAGES = {
  sedeRequired: 'Seleccione una sede.',
  sedeDenied: 'No tiene acceso a esta sede.',
  permissionDenied: 'No tiene permiso para realizar esta acción.',
} as const;

const sedeIdSchema = z.uuid();

/**
 * Runs after AuthGuard. Permissions are resolved from the user's roles in the
 * active sede only: a médico in sede A has no clinical access in sede B.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly access: AccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<Permission[] | undefined>(REQUIRED_PERMISSIONS, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!req.auth) throw new ForbiddenException(ACCESS_MESSAGES.permissionDenied);

    const parsed = sedeIdSchema.safeParse(req.headers[SEDE_HEADER]);
    if (!parsed.success) throw new BadRequestException(ACCESS_MESSAGES.sedeRequired);
    const sedeId = parsed.data;

    const permisos = await this.access.permissionsIn(req.auth.usuarioId, sedeId);
    if (permisos === null) throw new ForbiddenException(ACCESS_MESSAGES.sedeDenied);
    if (!required.every((p) => permisos.has(p))) throw new ForbiddenException(ACCESS_MESSAGES.permissionDenied);

    req.auth.sedeId = sedeId;
    req.auth.permisos = permisos;
    return true;
  }
}
