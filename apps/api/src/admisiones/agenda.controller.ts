import { Controller, Get, Query, Req } from '@nestjs/common';
import { esFechaValida, hoyEnBogota } from '@rutavital/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { RequirePermissions } from '../access/permissions.guard.js';
import { CurrentAuth, requestMeta, type AuthContext } from '../auth/decorators.js';
import { AdmisionesService, type Actor } from './admisiones.service.js';

const agendaSchema = z.object({
  fecha: z.string().refine(esFechaValida, 'Fecha inválida (use AAAA-MM-DD).').optional(),
  profesionalId: z.uuid().optional(),
});

const actor = (auth: AuthContext, req: Request): Actor => ({ usuarioId: auth.usuarioId, sedeId: auth.sedeId!, ...requestMeta(req) });

@Controller()
export class AgendaController {
  constructor(private readonly admisiones: AdmisionesService) {}

  /** Daily agenda of the active sede (default: today in Bogotá). */
  @RequirePermissions('agenda.leer')
  @Get('agenda')
  agenda(@Query({ schema: agendaSchema }) q: z.infer<typeof agendaSchema>, @CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.admisiones.agenda(q.fecha ?? hoyEnBogota(), q.profesionalId, actor(auth, req));
  }

  /** Tray of the signed-in professional: today's activated patients in arrival order. */
  @RequirePermissions('hc.escribir')
  @Get('bandeja')
  bandeja(@CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.admisiones.bandeja(actor(auth, req));
  }
}
