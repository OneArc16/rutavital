import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Put, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { RequirePermissions } from '../access/permissions.guard.js';
import { CLINICAL_PERMISSIONS, CORE_ADMIN_PERMISSIONS, ROLES_WITHOUT_CLINICAL_ACCESS } from '../access/role-permissions.js';
import { AuditService } from '../audit/audit.service.js';
import { CurrentAuth, type AuthContext } from '../auth/decorators.js';
import { SessionService } from '../auth/session.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { actorDe } from './usuarios.controller.js';

const permisosSchema = z.object({ permisos: z.array(z.string().trim().min(1).max(60)).max(100) });

/** Fine-grained permissions per role (plan: no fixed roles in code). Grants are global; assignments are per sede. */
@Controller('roles')
export class RolesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sessions: SessionService,
  ) {}

  @RequirePermissions('rol.gestionar')
  @Get()
  async listar() {
    const roles = await this.prisma.rol.findMany({
      orderBy: { codigo: 'asc' },
      select: { codigo: true, nombre: true, permisos: { select: { permiso: { select: { codigo: true } } } } },
    });
    return roles.map((r) => ({ codigo: r.codigo, nombre: r.nombre, permisos: r.permisos.map((p) => p.permiso.codigo).sort() }));
  }

  /**
   * Replaces the role grants. Users holding the role get their sessions closed,
   * so the change (including a new 2FA requirement) applies at once.
   */
  @RequirePermissions('rol.gestionar')
  @Put(':codigo/permisos')
  async reemplazar(
    @Param('codigo') codigo: string,
    @Body({ schema: permisosSchema }) dto: z.infer<typeof permisosSchema>,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    const rol = await this.prisma.rol.findUnique({
      where: { codigo },
      include: { permisos: { include: { permiso: true } } },
    });
    if (!rol) throw new NotFoundException('Rol no encontrado.');

    const solicitados = [...new Set(dto.permisos)];
    if (ROLES_WITHOUT_CLINICAL_ACCESS.includes(codigo) && solicitados.some((p) => CLINICAL_PERMISSIONS.includes(p))) {
      throw new BadRequestException(`El rol ${codigo} no puede recibir permisos clínicos.`);
    }
    if (codigo === 'administrador' && !CORE_ADMIN_PERMISSIONS.every((p) => solicitados.includes(p))) {
      throw new BadRequestException(`El rol administrador debe conservar: ${CORE_ADMIN_PERMISSIONS.join(', ')}.`);
    }
    const permisos = await this.prisma.permiso.findMany({ where: { codigo: { in: solicitados } } });
    const desconocidos = solicitados.filter((p) => !permisos.some((x) => x.codigo === p));
    if (desconocidos.length > 0) throw new BadRequestException(desconocidos.map((p) => `Permiso desconocido: ${p}.`));

    const antes = rol.permisos.map((p) => p.permiso.codigo).sort();
    await this.prisma.$transaction([
      this.prisma.rolPermiso.deleteMany({ where: { rolId: rol.id } }),
      this.prisma.rolPermiso.createMany({ data: permisos.map((p) => ({ rolId: rol.id, permisoId: p.id })) }),
    ]);

    const actor = actorDe(auth, req);
    await this.audit.record({
      accion: 'editar',
      entidad: 'rol',
      entidadId: rol.id,
      usuarioId: actor.usuarioId,
      sedeId: actor.sedeId,
      ip: actor.ip,
      userAgent: actor.userAgent,
      antes: { codigo, permisos: antes },
      despues: { codigo, permisos: solicitados.sort() },
    });

    const titulares = await this.prisma.usuarioRolSede.findMany({
      where: { rolId: rol.id },
      distinct: ['usuarioId'],
      select: { usuarioId: true },
    });
    for (const { usuarioId } of titulares) {
      await this.sessions.revokeAll(usuarioId, 'cambio_rol_sede', actor.usuarioId, actor);
    }
    return { codigo, nombre: rol.nombre, permisos: solicitados.sort() };
  }
}
