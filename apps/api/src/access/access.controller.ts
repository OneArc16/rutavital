import { Controller, Get } from '@nestjs/common';
import { CurrentAuth, type AuthContext } from '../auth/decorators.js';
import { AccessService } from './access.service.js';

@Controller('auth')
export class AccessController {
  constructor(private readonly access: AccessService) {}

  /** Sedes where the user has a role, with roles and permissions, for the sede selector. */
  @Get('sedes')
  sedes(@CurrentAuth() auth: AuthContext) {
    return this.access.sedesOf(auth.usuarioId);
  }
}
