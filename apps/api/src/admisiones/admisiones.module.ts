import { Module } from '@nestjs/common';
import { AdmisionesController } from './admisiones.controller.js';
import { AgendaController } from './agenda.controller.js';
import { AdmisionesService } from './admisiones.service.js';
import { ProfesionalesController } from './profesionales.controller.js';
import { ProfesionalesService } from './profesionales.service.js';
import { SoportesController } from './soportes.controller.js';
import { SoportesService } from './soportes.service.js';

@Module({
  controllers: [ProfesionalesController, AdmisionesController, AgendaController, SoportesController],
  providers: [ProfesionalesService, AdmisionesService, SoportesService],
})
export class AdmisionesModule {}
