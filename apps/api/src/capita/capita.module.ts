import { Module } from '@nestjs/common';
import { CapitaController } from './capita.controller.js';
import { CapitaService } from './capita.service.js';

@Module({
  controllers: [CapitaController],
  providers: [CapitaService],
  exports: [CapitaService],
})
export class CapitaModule {}
