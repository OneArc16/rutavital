import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { RequireAnyPermission, RequirePermissions } from '../access/permissions.guard.js';
import { CurrentAuth, requestMeta, type AuthContext } from '../auth/decorators.js';
import type { Actor } from './admisiones.service.js';
import { MAX_SOPORTE_BYTES, SoportesService } from './soportes.service.js';

const subirSchema = z.object({ tipo: z.enum(['autorizacion', 'orden', 'carne', 'otro']) });

const actor = (auth: AuthContext, req: Request): Actor => ({ usuarioId: auth.usuarioId, sedeId: auth.sedeId!, ...requestMeta(req) });

/** No class-level permission: upload and read need different ones. */
@Controller('admisiones/:admisionId/soportes')
export class SoportesController {
  constructor(private readonly soportes: SoportesService) {}

  @RequirePermissions('admision.gestionar')
  @Post()
  @UseInterceptors(FileInterceptor('archivo', { limits: { fileSize: MAX_SOPORTE_BYTES, files: 1 } }))
  subir(
    @Param('admisionId', ParseUUIDPipe) admisionId: string,
    @Body({ schema: subirSchema }) dto: z.infer<typeof subirSchema>,
    @UploadedFile() archivo: Express.Multer.File | undefined,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.soportes.subir(admisionId, dto.tipo, archivo, actor(auth, req));
  }

  /** Visible to admissions and to the professional inside the admission (plan). */
  @RequireAnyPermission('admision.gestionar', 'hc.leer')
  @Get()
  listar(@Param('admisionId', ParseUUIDPipe) admisionId: string, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.soportes.listar(admisionId, actor(auth, req));
  }

  @RequireAnyPermission('admision.gestionar', 'hc.leer')
  @Get(':soporteId/archivo')
  async descargar(
    @Param('admisionId', ParseUUIDPipe) admisionId: string,
    @Param('soporteId', ParseUUIDPipe) soporteId: string,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { soporte, bytes } = await this.soportes.descargar(admisionId, soporteId, actor(auth, req));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(bytes, {
      type: soporte.contentType,
      length: bytes.length,
      disposition: `attachment; filename="${encodeURIComponent(soporte.nombreOriginal)}"`,
    });
  }
}
