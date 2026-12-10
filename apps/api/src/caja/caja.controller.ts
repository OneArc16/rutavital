import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { esFechaValida, hoyEnBogota } from '@rutavital/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { RequirePermissions } from '../access/permissions.guard.js';
import { CurrentAuth, requestMeta, type AuthContext } from '../auth/decorators.js';
import { CierresService } from './cierres.service.js';
import { RecaudosService, type Actor } from './recaudos.service.js';

const recaudarSchema = z.object({ medioPago: z.enum(['efectivo', 'transferencia_qr', 'datafono']) });
const anularSchema = z.object({ motivo: z.string().trim().min(5).max(300) });
const exonerarSchema = z.object({ justificacion: z.string().trim().min(10).max(500) });
const fechaSchema = z.object({ fecha: z.string().refine(esFechaValida, 'Fecha inválida (use AAAA-MM-DD).').optional() });
const cierreSchema = z.object({
  efectivoContado: z.number().nonnegative().max(1e12),
  observaciones: z.string().trim().max(500).optional(),
});

const actor = (auth: AuthContext, req: Request): Actor => ({ usuarioId: auth.usuarioId, sedeId: auth.sedeId!, ...requestMeta(req) });

/** Cash desk (plan: permission caja.recaudar, assigned to the clerk or cashier role). */
@RequirePermissions('caja.recaudar')
@Controller()
export class CajaController {
  constructor(
    private readonly recaudos: RecaudosService,
    private readonly cierres: CierresService,
  ) {}

  /** The signed-in cashier's day in this sede: totals by means, annulled receipts, closing if any. */
  @Get('caja/resumen')
  resumen(@Query({ schema: fechaSchema }) q: z.infer<typeof fechaSchema>, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.cierres.resumen(q.fecha ?? hoyEnBogota(), actor(auth, req));
  }

  /** Closes today's cash with the counted cash; once per cashier, sede and day. */
  @Post('caja/cierre')
  cerrar(@Body({ schema: cierreSchema }) dto: z.infer<typeof cierreSchema>, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.cierres.cerrar(hoyEnBogota(), dto.efectivoContado, dto.observaciones, actor(auth, req));
  }

  @Get('caja/cierres')
  cierresDelDia(@Query({ schema: fechaSchema }) q: z.infer<typeof fechaSchema>, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.cierres.listar(q.fecha ?? hoyEnBogota(), actor(auth, req));
  }

  /** Today's admissions in this sede with a cuota to collect (or a pending settlement) and no valid receipt. */
  @Get('caja/pendientes')
  pendientes(@CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.recaudos.pendientes(hoyEnBogota(), actor(auth, req));
  }

  /** The signed-in cashier's receipts of the day in this sede, annulled ones included. */
  @Get('caja/recibos')
  recibos(@Query({ schema: fechaSchema }) q: z.infer<typeof fechaSchema>, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.recaudos.delDia(q.fecha ?? hoyEnBogota(), actor(auth, req));
  }

  /** The value is the cuota settled at activation; the client only chooses the payment means. */
  @Post('admisiones/:id/recaudo')
  recaudar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: recaudarSchema }) dto: z.infer<typeof recaudarSchema>,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.recaudos.recaudar(id, dto.medioPago, actor(auth, req));
  }

  @Get('recaudos/:id')
  obtener(@Param('id', ParseUUIDPipe) id: string, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.recaudos.obtener(id, actor(auth, req));
  }

  /** A receipt is never deleted: it is annulled with a reason and its value reversed. */
  @Post('recaudos/:id/anular')
  @HttpCode(200)
  anular(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: anularSchema }) dto: z.infer<typeof anularSchema>,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.recaudos.anular(id, dto.motivo, actor(auth, req));
  }

  @Post('admisiones/:id/exonerar')
  @HttpCode(200)
  exonerar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: exonerarSchema }) dto: z.infer<typeof exonerarSchema>,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
  ) {
    return this.recaudos.exonerar(id, dto.justificacion, actor(auth, req));
  }
}
