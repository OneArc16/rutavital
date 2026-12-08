import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import {
  acompananteSchema,
  actualizarPacienteSchema,
  crearPacienteSchema,
  type Acompanante,
  type ActualizarPaciente,
  type CrearPaciente,
} from '@rutavital/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { RequirePermissions } from '../access/permissions.guard.js';
import { CurrentAuth, requestMeta, type AuthContext } from '../auth/decorators.js';
import { PacientesService, type Actor } from './pacientes.service.js';

const buscarSchema = z.object({
  tipoDoc: z.string().trim().toUpperCase().regex(/^[A-Z]{2,3}$/),
  numDoc: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,20}$/),
});

const actor = (auth: AuthContext, req: Request): Actor => ({
  usuarioId: auth.usuarioId,
  sedeId: auth.sedeId,
  ...requestMeta(req),
});

@Controller('pacientes')
export class PacientesController {
  constructor(private readonly pacientes: PacientesService) {}

  @RequirePermissions('paciente.crear')
  @Post()
  crear(@Body({ schema: crearPacienteSchema }) dto: CrearPaciente, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.pacientes.crear(dto, actor(auth, req));
  }

  /** Admissions search: by document type and number. */
  @RequirePermissions('paciente.leer')
  @Get()
  buscar(
    @Query({ schema: buscarSchema }) q: z.infer<typeof buscarSchema>,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.pacientes.buscar(q.tipoDoc, q.numDoc, actor(auth, req));
  }

  @RequirePermissions('paciente.editar')
  @Patch(':id')
  actualizar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: actualizarPacienteSchema }) dto: ActualizarPaciente,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.pacientes.actualizar(id, dto, actor(auth, req));
  }

  @RequirePermissions('paciente.editar')
  @Post(':id/acompanantes')
  agregarAcompanante(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: acompananteSchema }) dto: Acompanante,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.pacientes.agregarAcompanante(id, dto, actor(auth, req));
  }

  /** Companions are never deleted; a minor always keeps at least one. */
  @RequirePermissions('paciente.editar')
  @Patch(':id/acompanantes/:acompananteId/desactivar')
  desactivarAcompanante(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('acompananteId', ParseUUIDPipe) acompananteId: string,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.pacientes.desactivarAcompanante(id, acompananteId, actor(auth, req));
  }
}
