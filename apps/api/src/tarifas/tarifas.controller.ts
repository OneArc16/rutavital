import { Body, Controller, Get, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { esFechaValida, hoyEnBogota, REGIMEN } from '@rutavital/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { RequirePermissions } from '../access/permissions.guard.js';
import { CurrentAuth, requestMeta, type AuthContext } from '../auth/decorators.js';
import { TarifasService, type Actor } from './tarifas.service.js';

const anioSchema = z.number().int().min(2020).max(2200);
const dinero = z.number().nonnegative().max(1e12).nullable().optional();

const uvbSchema = z.object({ valor: z.number().positive().max(1e7), norma: z.string().trim().min(3).max(200) });

const tarifaSchema = z.object({
  anio: anioSchema,
  regimen: z.enum(REGIMEN),
  tipoAfiliado: z.enum(['cotizante', 'beneficiario']),
  rango: z.enum(['A', 'B', 'C']),
  concepto: z.enum(['cuota_moderadora', 'copago']),
  valorUvb: z.number().nonnegative().max(1e5).nullable().optional(),
  valorPesos: dinero,
  topeEvento: dinero,
  topeAnual: dinero,
});

const editarSchema = tarifaSchema.pick({ valorUvb: true, valorPesos: true, topeEvento: true, topeAnual: true });
const listarSchema = z.object({ anio: z.coerce.number().pipe(anioSchema) });
const estadoSchema = z.object({ hoy: z.string().refine(esFechaValida).optional() });

const actor = (auth: AuthContext, req: Request): Actor => ({ usuarioId: auth.usuarioId, sedeId: auth.sedeId, ...requestMeta(req) });

/** "Tarifas y exenciones" (plan): permission tarifas.editar; every change audited. */
@RequirePermissions('tarifas.editar')
@Controller('tarifas')
export class TarifasController {
  constructor(private readonly tarifas: TarifasService) {}

  @Put('uvb/:anio')
  guardarUvb(
    @Param('anio', ParseIntPipe) anio: number,
    @Body({ schema: uvbSchema }) dto: z.infer<typeof uvbSchema>,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.tarifas.guardarUvb(anioSchema.parse(anio), dto.valor, dto.norma, actor(auth, req));
  }

  @Get('estado')
  estado(@Query({ schema: estadoSchema }) q: z.infer<typeof estadoSchema>) {
    return this.tarifas.estado(q.hoy ?? hoyEnBogota());
  }

  @Get()
  listar(@Query({ schema: listarSchema }) q: z.infer<typeof listarSchema>) {
    return this.tarifas.listar(q.anio);
  }

  @Post()
  crear(@Body({ schema: tarifaSchema }) dto: z.infer<typeof tarifaSchema>, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.tarifas.crear(dto, actor(auth, req));
  }

  @Patch(':id')
  actualizar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: editarSchema }) dto: z.infer<typeof editarSchema>,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.tarifas.actualizar(id, dto, actor(auth, req));
  }

  @Post('vigencias/:anio/siguiente')
  vigenciaSiguiente(@Param('anio', ParseIntPipe) anio: number, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.tarifas.crearVigenciaSiguiente(anioSchema.parse(anio), actor(auth, req));
  }
}
