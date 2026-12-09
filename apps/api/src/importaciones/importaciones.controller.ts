import { Controller, Get, Post, Req, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { RequirePermissions } from '../access/permissions.guard.js';
import { CurrentAuth, requestMeta, type AuthContext } from '../auth/decorators.js';
import { ImportacionesService, XLSX_TYPE, type Actor } from './importaciones.service.js';

const actor = (auth: AuthContext, req: Request): Actor => ({ usuarioId: auth.usuarioId, sedeId: auth.sedeId, ...requestMeta(req) });

@RequirePermissions('paciente.importar')
@Controller('importaciones/pacientes')
export class ImportacionesController {
  constructor(private readonly importaciones: ImportacionesService) {}

  @Get('plantilla')
  async plantilla() {
    return new StreamableFile(await this.importaciones.plantilla(), {
      type: XLSX_TYPE,
      disposition: 'attachment; filename="plantilla-pacientes.xlsx"',
    });
  }

  /** Step 2: validates without saving any patient and returns the preview of the draft batch. */
  @Post()
  @UseInterceptors(FileInterceptor('archivo', { limits: { fileSize: 20 * 1024 * 1024, files: 1 } }))
  previsualizar(@UploadedFile() archivo: Express.Multer.File | undefined, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.importaciones.previsualizar(archivo, actor(auth, req));
  }
}
