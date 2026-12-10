import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { bloqueoSchema, horarioSchema, type Bloqueo, type Horario } from '@rutavital/shared';
import type { Request } from 'express';
import { RequireAnyPermission, RequirePermissions } from '../access/permissions.guard.js';
import type { Actor } from '../admisiones/admisiones.service.js';
import { CurrentAuth, requestMeta, type AuthContext } from '../auth/decorators.js';
import { HorariosService } from './horarios.service.js';

/** PermissionsGuard sets the active sede on every route here. */
const actor = (auth: AuthContext, req: Request): Actor => ({ usuarioId: auth.usuarioId, sedeId: auth.sedeId!, ...requestMeta(req) });

/** Citas S2: administrators configure schedules and blocks; admissions read them to assign appointments. */
@Controller()
export class HorariosController {
  constructor(private readonly horarios: HorariosService) {}

  @RequireAnyPermission('agenda.configurar', 'cita.gestionar')
  @Get('profesionales/:id/horarios')
  listar(@Param('id', ParseUUIDPipe) id: string) {
    return this.horarios.listar(id);
  }

  @RequirePermissions('agenda.configurar')
  @Post('profesionales/:id/horarios')
  crear(@Param('id', ParseUUIDPipe) id: string, @Body({ schema: horarioSchema }) dto: Horario, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.horarios.crear(id, dto, actor(auth, req));
  }

  @RequirePermissions('agenda.configurar')
  @Patch('horarios/:id/desactivar')
  @HttpCode(200)
  desactivar(@Param('id', ParseUUIDPipe) id: string, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.horarios.desactivar(id, actor(auth, req));
  }

  @RequireAnyPermission('agenda.configurar', 'cita.gestionar')
  @Get('profesionales/:id/bloqueos')
  listarBloqueos(@Param('id', ParseUUIDPipe) id: string) {
    return this.horarios.listarBloqueos(id);
  }

  @RequirePermissions('agenda.configurar')
  @Post('profesionales/:id/bloqueos')
  bloquear(@Param('id', ParseUUIDPipe) id: string, @Body({ schema: bloqueoSchema }) dto: Bloqueo, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.horarios.bloquear(id, dto, actor(auth, req));
  }

  @RequirePermissions('agenda.configurar')
  @Patch('bloqueos/:id/desactivar')
  @HttpCode(200)
  desbloquear(@Param('id', ParseUUIDPipe) id: string, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.horarios.desbloquear(id, actor(auth, req));
  }
}
