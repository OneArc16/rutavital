import { Module } from '@nestjs/common';
import { ProfesionalesController } from './profesionales.controller.js';

@Module({
  controllers: [ProfesionalesController],
})
export class AdmisionesModule {}
