import { Module } from '@nestjs/common';
import { TarifasController } from './tarifas.controller.js';
import { TarifasService } from './tarifas.service.js';

@Module({
  controllers: [TarifasController],
  providers: [TarifasService],
  exports: [TarifasService],
})
export class TarifasModule {}
