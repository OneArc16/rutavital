import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { RolesController } from './roles.controller.js';
import { UsuariosController } from './usuarios.controller.js';
import { UsuariosService } from './usuarios.service.js';

@Module({
  imports: [AccessModule, AuthModule],
  controllers: [UsuariosController, RolesController],
  providers: [UsuariosService],
})
export class UsuariosModule {}
