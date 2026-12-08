import { Controller, Get } from '@nestjs/common';
import { RequirePermissions } from '../access/permissions.guard.js';
import { CurrentAuth, type AuthContext } from '../auth/decorators.js';
import { ProfesionalesService } from './profesionales.service.js';

/** Professionals that can be assigned attentions in the active sede (activation dropdown). */
@Controller('profesionales')
export class ProfesionalesController {
  constructor(private readonly profesionales: ProfesionalesService) {}

  @RequirePermissions('admision.gestionar')
  @Get()
  disponibles(@CurrentAuth() auth: AuthContext) {
    return this.profesionales.disponibles(auth.sedeId!);
  }
}
