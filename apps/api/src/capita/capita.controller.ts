import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { esFechaValida, hoyEnBogota } from '@rutavital/shared';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { z } from 'zod';
import { RequirePermissions } from '../access/permissions.guard.js';
import { CurrentAuth, requestMeta, type AuthContext } from '../auth/decorators.js';
import { CapitaService, type Actor } from './capita.service.js';

const cargueSchema = z.object({ periodo: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Periodo inválido (use AAAA-MM).') });

const fechaSchema = z.object({ fecha: z.string().refine(esFechaValida, 'Fecha inválida (use AAAA-MM-DD).').optional() });
const novedadSchema = z.object({
  accion: z.enum(['verificacion_adres', 'atencion_evento', 'reporte_eps']),
  resultado: z.string().trim().min(3).max(300).optional(),
  fechaVerificacion: z.string().refine(esFechaValida, 'Fecha inválida (use AAAA-MM-DD).').optional(),
  observaciones: z.string().trim().max(500).optional(),
});

const actor = (auth: AuthContext, req: Request): Actor => ({ usuarioId: auth.usuarioId, sedeId: auth.sedeId!, ...requestMeta(req) });

@Controller()
export class CapitaController {
  constructor(private readonly capita: CapitaService) {}

  /** Multipart: `archivo` (CSV from the EPS) and `periodo` (AAAA-MM). Admissions loads it (plan). */
  @RequirePermissions('capita.cargar')
  @Post('contratos/:contratoId/poblacion')
  @UseInterceptors(FileInterceptor('archivo', { limits: { fileSize: 50 * 1024 * 1024, files: 1 } }))
  cargar(
    @Param('contratoId', ParseUUIDPipe) contratoId: string,
    @Body({ schema: cargueSchema }) dto: z.infer<typeof cargueSchema>,
    @UploadedFile() archivo: Express.Multer.File | undefined,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.capita.cargar(contratoId, dto.periodo, archivo, actor(auth, req));
  }

  /** "En cápita · EPS · régimen · periodo" or the reason why not (default: today). */
  @RequirePermissions('admision.gestionar')
  @Get('pacientes/:id/capita')
  indicador(
    @Param('id', ParseUUIDPipe) id: string,
    @Query({ schema: fechaSchema }) q: z.infer<typeof fechaSchema>,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.capita.indicador(id, q.fecha ?? hoyEnBogota(), actor(auth, req));
  }

  @RequirePermissions('admision.gestionar')
  @Post('admisiones/:id/novedad-capita')
  registrarNovedad(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: novedadSchema }) dto: z.infer<typeof novedadSchema>,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.capita.registrarNovedad(id, dto, actor(auth, req));
  }

  @RequirePermissions('admision.gestionar')
  @Get('admisiones/:id/novedades-capita')
  novedades(@Param('id', ParseUUIDPipe) id: string, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.capita.novedades(id, actor(auth, req));
  }
}
