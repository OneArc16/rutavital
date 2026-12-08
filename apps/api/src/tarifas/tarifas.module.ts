import { Module } from '@nestjs/common';
import { ExencionesController } from './exenciones.controller.js';
import { ExencionesService } from './exenciones.service.js';
import { TarifasController } from './tarifas.controller.js';
import { TarifasService } from './tarifas.service.js';

@Module({
  controllers: [TarifasController, ExencionesController],
  providers: [TarifasService, ExencionesService],
  exports: [TarifasService, ExencionesService],
})
export class TarifasModule {}
