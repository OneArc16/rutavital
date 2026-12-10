import { Module } from '@nestjs/common';
import { AdmisionesModule } from '../admisiones/admisiones.module.js';
import { CitasController } from './citas.controller.js';
import { CitasService } from './citas.service.js';
import { HorariosController } from './horarios.controller.js';
import { HorariosService } from './horarios.service.js';

/** Appointments module: professional schedules, slots and appointments assigned by admissions. */
@Module({
  imports: [AdmisionesModule],
  controllers: [HorariosController, CitasController],
  providers: [HorariosService, CitasService],
})
export class CitasModule {}
