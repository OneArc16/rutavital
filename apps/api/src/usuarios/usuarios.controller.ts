import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { RequirePermissions } from '../access/permissions.guard.js';
import { CurrentAuth, requestMeta, type AuthContext } from '../auth/decorators.js';
import { UsuariosService, type Actor } from './usuarios.service.js';

const asignacionSchema = z.object({ rol: z.string().trim().min(1).max(50), sedeId: z.uuid() });
const asignacionesSchema = z.array(asignacionSchema).max(50);

const profesionalSchema = z.object({
  registroRethus: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,30}$/),
  profesion: z.enum(['medicina', 'enfermeria', 'odontologia']),
  especialidad: z.string().trim().min(1).max(100).optional(),
  activo: z.boolean().optional(),
});

const crearSchema = z.object({
  usuario: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,50}$/),
  email: z.email().max(150),
  nombres: z.string().trim().min(1).max(100),
  apellidos: z.string().trim().min(1).max(100),
  asignaciones: asignacionesSchema.default([]),
});

const actualizarSchema = z
  .object({
    nombres: z.string().trim().min(1).max(100),
    apellidos: z.string().trim().min(1).max(100),
    email: z.email().max(150),
  })
  .partial();

export const actorDe = (auth: AuthContext, req: Request): Actor => ({
  usuarioId: auth.usuarioId,
  sedeId: auth.sedeId,
  ...requestMeta(req),
});

@Controller('usuarios')
export class UsuariosController {
  constructor(private readonly usuarios: UsuariosService) {}

  /** The response carries the temporary password once; it is never stored in clear text or audited. */
  @RequirePermissions('usuario.crear')
  @Post()
  crear(@Body({ schema: crearSchema }) dto: z.infer<typeof crearSchema>, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.usuarios.crear(dto, actorDe(auth, req));
  }

  @RequirePermissions('usuario.editar')
  @Get()
  listar(@CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.usuarios.listar(actorDe(auth, req));
  }

  @RequirePermissions('usuario.editar')
  @Patch(':id')
  actualizar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: actualizarSchema }) dto: z.infer<typeof actualizarSchema>,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.usuarios.actualizar(id, dto, actorDe(auth, req));
  }

  @RequirePermissions('usuario.desactivar')
  @Post(':id/desactivar')
  @HttpCode(200)
  desactivar(@Param('id', ParseUUIDPipe) id: string, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.usuarios.desactivar(id, actorDe(auth, req));
  }

  @RequirePermissions('usuario.desactivar')
  @Post(':id/activar')
  @HttpCode(200)
  activar(@Param('id', ParseUUIDPipe) id: string, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.usuarios.activar(id, actorDe(auth, req));
  }

  /** Answers the new temporary password once. */
  @RequirePermissions('usuario.editar')
  @Post(':id/restablecer-contrasena')
  @HttpCode(200)
  restablecerContrasena(@Param('id', ParseUUIDPipe) id: string, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.usuarios.restablecerContrasena(id, actorDe(auth, req));
  }

  /** Answers the new temporary password once. */
  @RequirePermissions('usuario.editar')
  @Post(':id/restablecer-2fa')
  @HttpCode(200)
  restablecer2fa(@Param('id', ParseUUIDPipe) id: string, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.usuarios.restablecer2fa(id, actorDe(auth, req));
  }

  @RequirePermissions('rol.gestionar')
  @Post(':id/asignaciones')
  agregarAsignacion(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: asignacionSchema }) dto: z.infer<typeof asignacionSchema>,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.usuarios.agregarAsignacion(id, dto, actorDe(auth, req));
  }

  @RequirePermissions('rol.gestionar')
  @Post(':id/asignaciones/retirar')
  @HttpCode(200)
  retirarAsignacion(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: asignacionSchema }) dto: z.infer<typeof asignacionSchema>,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.usuarios.retirarAsignacion(id, dto, actorDe(auth, req));
  }

  @RequirePermissions('usuario.editar')
  @Put(':id/profesional')
  registrarProfesional(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: profesionalSchema }) dto: z.infer<typeof profesionalSchema>,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.usuarios.registrarProfesional(id, dto, actorDe(auth, req));
  }
}
