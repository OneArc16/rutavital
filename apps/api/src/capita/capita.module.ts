import { Module } from '@nestjs/common';
import { ContratosModule } from '../contratos/contratos.module.js';
import { CapitaController } from './capita.controller.js';
import { CapitaService } from './capita.service.js';

@Module({
  imports: [ContratosModule],
  controllers: [CapitaController],
  providers: [CapitaService],
  exports: [CapitaService],
})
export class CapitaModule {}
