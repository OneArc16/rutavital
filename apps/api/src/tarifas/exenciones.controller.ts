import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { esFechaValida, REGIMEN, TIPOS_ATENCION } from '@rutavital/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { RequirePermissions } from '../access/permissions.guard.js';
import { CurrentAuth, requestMeta, type AuthContext } from '../auth/decorators.js';
import { ExencionesService } from './exenciones.service.js';
import type { Actor } from './tarifas.service.js';

const fechaSchema = z.string().refine(esFechaValida, 'Fecha inválida (use AAAA-MM-DD).');

const exencionSchema = z.object({
  tipo: z.enum(['decreto', 'programa', 'otro']),
  motivo: z.string().trim().min(3).max(300),
  norma: z.string().trim().min(3).max(200),
  vigenciaDesde: fechaSchema,
  vigenciaHasta: fechaSchema,
  regimen: z.enum(REGIMEN).nullable().optional(),
  tipoAtencion: z.enum(TIPOS_ATENCION).nullable().optional(),
  activo: z.boolean().optional(),
});

const actor = (auth: AuthContext, req: Request): Actor => ({ usuarioId: auth.usuarioId, sedeId: auth.sedeId, ...requestMeta(req) });

/** Same screen as tariffs in the plan ("Tarifas y exenciones"): permission tarifas.editar. */
@RequirePermissions('tarifas.editar')
@Controller('exenciones')
export class ExencionesController {
  constructor(private readonly exenciones: ExencionesService) {}

  @Get()
  listar() {
    return this.exenciones.listar();
  }

  @Post()
  crear(@Body({ schema: exencionSchema }) dto: z.infer<typeof exencionSchema>, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.exenciones.crear(dto, actor(auth, req));
  }

  @Patch(':id')
  actualizar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: exencionSchema.partial() }) dto: Partial<z.infer<typeof exencionSchema>>,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.exenciones.actualizar(id, dto, actor(auth, req));
  }
}
