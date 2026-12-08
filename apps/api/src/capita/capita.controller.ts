import { Body, Controller, Param, ParseUUIDPipe, Post, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { z } from 'zod';
import { RequirePermissions } from '../access/permissions.guard.js';
import { CurrentAuth, requestMeta, type AuthContext } from '../auth/decorators.js';
import { CapitaService, type Actor } from './capita.service.js';

const cargueSchema = z.object({ periodo: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Periodo inválido (use AAAA-MM).') });

const actor = (auth: AuthContext, req: Request): Actor => ({ usuarioId: auth.usuarioId, sedeId: auth.sedeId!, ...requestMeta(req) });

@Controller('contratos/:contratoId/poblacion')
export class CapitaController {
  constructor(private readonly capita: CapitaService) {}

  /** Multipart: `archivo` (CSV from the EPS) and `periodo` (AAAA-MM). Admissions loads it (plan). */
  @RequirePermissions('capita.cargar')
  @Post()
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
}
