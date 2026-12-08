import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { esFechaValida, REGIMEN } from '@rutavital/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { RequirePermissions } from '../access/permissions.guard.js';
import { CurrentAuth, requestMeta, type AuthContext } from '../auth/decorators.js';
import { ContratosService, type Actor } from './contratos.service.js';

const fechaSchema = z.string().refine(esFechaValida, 'Fecha inválida (use AAAA-MM-DD).');

const contratoSchema = z.object({
  epsCodigo: z.string().trim().toUpperCase().min(1),
  numero: z.string().trim().min(1).max(50),
  cucon: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,40}$/),
  modalidad: z.enum(['capita', 'evento', 'pgp']),
  regimen: z.enum(REGIMEN),
  fechaInicio: fechaSchema,
  fechaFin: fechaSchema,
  valorMensual: z.number().nonnegative().max(1e13).nullable().optional(),
  activo: z.boolean().optional(),
  sedes: z.array(z.uuid()).min(1).max(100),
  servicios: z.array(z.string().trim().toUpperCase()).max(5000),
});

const actor = (auth: AuthContext, req: Request): Actor => ({ usuarioId: auth.usuarioId, sedeId: auth.sedeId, ...requestMeta(req) });

@RequirePermissions('contrato.gestionar')
@Controller('contratos')
export class ContratosController {
  constructor(private readonly contratos: ContratosService) {}

  @Post()
  crear(@Body({ schema: contratoSchema }) dto: z.infer<typeof contratoSchema>, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.contratos.crear(dto, actor(auth, req));
  }

  /** Contracts linked to sedes the administrator manages. */
  @Get()
  listar(@CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.contratos.listar(actor(auth, req));
  }

  @Patch(':id')
  actualizar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: contratoSchema.partial() }) dto: Partial<z.infer<typeof contratoSchema>>,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.contratos.actualizar(id, dto, actor(auth, req));
  }
}
