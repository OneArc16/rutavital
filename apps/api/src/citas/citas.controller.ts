import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { esFechaValida, MENSAJES_CITA, TIPOS_ATENCION } from '@rutavital/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { RequirePermissions } from '../access/permissions.guard.js';
import type { Actor } from '../admisiones/admisiones.service.js';
import { CurrentAuth, requestMeta, type AuthContext } from '../auth/decorators.js';
import { CitasService } from './citas.service.js';

const asignarSchema = z.object({
  pacienteId: z.uuid(),
  profesionalId: z.uuid(),
  inicio: z.iso.datetime({ offset: true }),
  tipoAtencion: z.enum(TIPOS_ATENCION).optional(),
  nota: z.string().trim().min(1).max(300).optional(),
});
const diaSchema = z.object({ fecha: z.string().refine(esFechaValida, MENSAJES_CITA.fechaInvalida), profesionalId: z.uuid().optional() });
const cancelarSchema = z.object({ motivo: z.string().trim().min(5).max(300) });

const actor = (auth: AuthContext, req: Request): Actor => ({ usuarioId: auth.usuarioId, sedeId: auth.sedeId!, ...requestMeta(req) });

/** Citas S4, S5: appointments assigned by admissions in the active sede. */
@RequirePermissions('cita.gestionar')
@Controller()
export class CitasController {
  constructor(private readonly citas: CitasService) {}

  @Post('citas')
  asignar(@Body({ schema: asignarSchema }) dto: z.infer<typeof asignarSchema>, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.citas.asignar(dto, actor(auth, req));
  }

  @Get('citas')
  dia(@Query({ schema: diaSchema }) q: z.infer<typeof diaSchema>, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.citas.listarDia(q.fecha, q.profesionalId, actor(auth, req));
  }

  @Get('pacientes/:id/citas')
  proximas(@Param('id', ParseUUIDPipe) id: string, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.citas.proximasDePaciente(id, actor(auth, req));
  }

  @Post('citas/:id/cancelar')
  @HttpCode(200)
  cancelar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: cancelarSchema }) dto: z.infer<typeof cancelarSchema>,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.citas.cancelar(id, dto.motivo, actor(auth, req));
  }

  @Post('citas/:id/no-asistio')
  @HttpCode(200)
  noAsistio(@Param('id', ParseUUIDPipe) id: string, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.citas.noAsistio(id, actor(auth, req));
  }

  /** Opens the admission (201) and marks the appointment fulfilled. */
  @Post('citas/:id/llegada')
  llegada(@Param('id', ParseUUIDPipe) id: string, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.citas.llegada(id, actor(auth, req));
  }
}
