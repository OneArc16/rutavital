import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { ContratosController } from './contratos.controller.js';
import { ContratosService } from './contratos.service.js';

@Module({
  imports: [AccessModule],
  controllers: [ContratosController],
  providers: [ContratosService],
  exports: [ContratosService],
})
export class ContratosModule {}
