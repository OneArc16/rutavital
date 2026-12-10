import { Module } from '@nestjs/common';
import { ContratosModule } from '../contratos/contratos.module.js';
import { TarifasModule } from '../tarifas/tarifas.module.js';
import { AdmisionesController } from './admisiones.controller.js';
import { AgendaController } from './agenda.controller.js';
import { AdmisionesService } from './admisiones.service.js';
import { ProfesionalesController } from './profesionales.controller.js';
import { ProfesionalesService } from './profesionales.service.js';
import { SoportesController } from './soportes.controller.js';
import { SoportesService } from './soportes.service.js';

@Module({
  imports: [ContratosModule, TarifasModule],
  controllers: [ProfesionalesController, AdmisionesController, AgendaController, SoportesController],
  providers: [ProfesionalesService, AdmisionesService, SoportesService],
  exports: [ProfesionalesService, AdmisionesService],
})
export class AdmisionesModule {}
