import { Module } from '@nestjs/common';
import { ColaImportaciones } from './cola.js';
import { ImportacionesController } from './importaciones.controller.js';
import { ImportacionesService } from './importaciones.service.js';
import { ProcesadorImportacion } from './procesador.js';

@Module({
  controllers: [ImportacionesController],
  providers: [ImportacionesService, ProcesadorImportacion, ColaImportaciones],
})
export class ImportacionesModule {}
