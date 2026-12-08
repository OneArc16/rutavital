import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { esFechaValida, TIPOS_ATENCION } from '@rutavital/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { RequirePermissions } from '../access/permissions.guard.js';
import { CurrentAuth, requestMeta, type AuthContext } from '../auth/decorators.js';
import { AdmisionesService, type Actor } from './admisiones.service.js';

const registrarSchema = z.object({ pacienteId: z.uuid() });

const activarSchema = z.object({
  tipoAtencion: z.enum(TIPOS_ATENCION),
  profesionalId: z.uuid(),
  fechaAtencion: z.string().refine(esFechaValida, 'Fecha inválida (use AAAA-MM-DD).'),
  numeroAutorizacion: z.string().trim().min(1).max(50).optional(),
  contratoId: z.uuid().optional(),
});

const contratosSchema = z.object({ fechaAtencion: z.string().refine(esFechaValida, 'Fecha inválida (use AAAA-MM-DD).') });

const anularSchema = z.object({ motivo: z.string().trim().min(5).max(300) });

/** PermissionsGuard sets the active sede on every route here. */
const actor = (auth: AuthContext, req: Request): Actor => ({
  usuarioId: auth.usuarioId,
  sedeId: auth.sedeId!,
  ...requestMeta(req),
});

@RequirePermissions('admision.gestionar')
@Controller('admisiones')
export class AdmisionesController {
  constructor(private readonly admisiones: AdmisionesService) {}

  @Post()
  registrar(@Body({ schema: registrarSchema }) dto: z.infer<typeof registrarSchema>, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.admisiones.registrar(dto.pacienteId, actor(auth, req));
  }

  @Get(':id')
  obtener(@Param('id', ParseUUIDPipe) id: string, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.admisiones.obtener(id, actor(auth, req));
  }

  /** Contracts in force for the patient's EPS and regime in this sede (activation choices). */
  @Get(':id/contratos')
  contratos(
    @Param('id', ParseUUIDPipe) id: string,
    @Query({ schema: contratosSchema }) q: z.infer<typeof contratosSchema>,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.admisiones.contratosCandidatos(id, q.fechaAtencion, actor(auth, req));
  }

  /** Life course and EPS/regime snapshot are computed here, never sent by the client. */
  @Post(':id/activar')
  @HttpCode(200)
  activar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: activarSchema }) dto: z.infer<typeof activarSchema>,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.admisiones.activar(id, dto, actor(auth, req));
  }

  @Post(':id/anular')
  @HttpCode(200)
  anular(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: anularSchema }) dto: z.infer<typeof anularSchema>,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.admisiones.anular(id, dto.motivo, actor(auth, req));
  }

  @Post(':id/no-asistio')
  @HttpCode(200)
  noAsistio(@Param('id', ParseUUIDPipe) id: string, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.admisiones.noAsistio(id, actor(auth, req));
  }
}
