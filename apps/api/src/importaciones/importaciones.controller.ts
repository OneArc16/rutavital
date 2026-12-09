import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { z } from 'zod';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { RequirePermissions } from '../access/permissions.guard.js';
import { CurrentAuth, requestMeta, type AuthContext } from '../auth/decorators.js';
import { ColaImportaciones } from './cola.js';
import { ImportacionesService, XLSX_TYPE, type Actor } from './importaciones.service.js';

const confirmarSchema = z.object({ duplicados: z.enum(['omitir', 'actualizar']) });

const actor = (auth: AuthContext, req: Request): Actor => ({ usuarioId: auth.usuarioId, sedeId: auth.sedeId, ...requestMeta(req) });

@RequirePermissions('paciente.importar')
@Controller('importaciones/pacientes')
export class ImportacionesController {
  constructor(
    private readonly importaciones: ImportacionesService,
    private readonly cola: ColaImportaciones,
  ) {}

  @Get()
  listar() {
    return this.importaciones.listar();
  }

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

  @Get(':id')
  estado(@Param('id', ParseUUIDPipe) id: string) {
    return this.importaciones.estado(id);
  }

  /** Step 3–4: choose what to do with existing patients and process in the background. */
  @Post(':id/confirmar')
  @HttpCode(202)
  confirmar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: confirmarSchema }) dto: z.infer<typeof confirmarSchema>,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.importaciones.confirmar(id, dto.duplicados, actor(auth, req), (loteId) => this.cola.encolar(loteId));
  }

  @Get(':id/errores')
  async errores(@Param('id', ParseUUIDPipe) id: string) {
    return new StreamableFile(await this.importaciones.erroresXlsx(id), {
      type: XLSX_TYPE,
      disposition: `attachment; filename="errores-${id}.xlsx"`,
    });
  }

  /** Step 5: reverts the whole batch while its patients have no attentions (plan). */
  @Post(':id/revertir')
  @HttpCode(200)
  revertir(@Param('id', ParseUUIDPipe) id: string, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.importaciones.revertir(id, actor(auth, req));
  }
}
