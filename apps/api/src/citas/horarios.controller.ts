import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import {
  bloqueoSchema,
  editarHorarioLaboralSchema,
  esFechaValida,
  generarAgendaSchema,
  horarioLaboralSchema,
  MENSAJES_CITA,
  type Bloqueo,
  type GenerarAgenda,
  type HorarioLaboral,
} from '@rutavital/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { RequireAnyPermission, RequirePermissions } from '../access/permissions.guard.js';
import type { Actor } from '../admisiones/admisiones.service.js';
import { CurrentAuth, requestMeta, type AuthContext } from '../auth/decorators.js';
import { HorariosService } from './horarios.service.js';

/** PermissionsGuard sets the active sede on every route here. */
const actor = (auth: AuthContext, req: Request): Actor => ({ usuarioId: auth.usuarioId, sedeId: auth.sedeId!, ...requestMeta(req) });

const MAX_DIAS = 31;
const fecha = z.string().refine(esFechaValida, MENSAJES_CITA.fechaInvalida);
const cuposSchema = z
  .object({ desde: fecha, hasta: fecha })
  .refine((q) => q.hasta >= q.desde, { path: ['hasta'], message: MENSAJES_CITA.rangoInvertido })
  .refine((q) => (Date.parse(q.hasta) - Date.parse(q.desde)) / 86_400_000 < MAX_DIAS, { path: ['hasta'], message: MENSAJES_CITA.rangoLargo });

/** Citas S7-S9: administrators configure work schedules, blocks and generate agendas; admissions read them. */
@Controller()
export class HorariosController {
  constructor(private readonly horarios: HorariosService) {}

  @RequireAnyPermission('agenda.configurar', 'cita.gestionar')
  @Get('horarios-laborales')
  listar(@CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.horarios.listar(actor(auth, req));
  }

  @RequirePermissions('agenda.configurar')
  @Post('horarios-laborales')
  crear(@Body({ schema: horarioLaboralSchema }) dto: HorarioLaboral, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.horarios.crear(dto, actor(auth, req));
  }

  @RequirePermissions('agenda.configurar')
  @Put('horarios-laborales/:id')
  editar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: editarHorarioLaboralSchema }) dto: z.infer<typeof editarHorarioLaboralSchema>,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.horarios.editar(id, dto, actor(auth, req));
  }

  @RequirePermissions('agenda.configurar')
  @Patch('horarios-laborales/:id/desactivar')
  @HttpCode(200)
  desactivar(@Param('id', ParseUUIDPipe) id: string, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.horarios.desactivar(id, actor(auth, req));
  }

  /** Citas S12: what "Generar agenda" would create, without storing anything. */
  @RequirePermissions('agenda.configurar')
  @Post('agendas/calcular')
  @HttpCode(200)
  calcular(@Body({ schema: generarAgendaSchema }) dto: GenerarAgenda, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.horarios.generar(dto, actor(auth, req), true);
  }

  @RequirePermissions('agenda.configurar')
  @Post('agendas/generar')
  generar(@Body({ schema: generarAgendaSchema }) dto: GenerarAgenda, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.horarios.generar(dto, actor(auth, req));
  }

  @RequireAnyPermission('agenda.configurar', 'cita.gestionar')
  @Get('agendas/generaciones')
  generaciones(@CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.horarios.generaciones(actor(auth, req));
  }

  /** Citas S9: stored slots to assign appointments. */
  @RequirePermissions('cita.gestionar')
  @Get('profesionales/:id/cupos')
  cupos(
    @Param('id', ParseUUIDPipe) id: string,
    @Query({ schema: cuposSchema }) q: z.infer<typeof cuposSchema>,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.horarios.cupos(id, q.desde, q.hasta, actor(auth, req));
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
