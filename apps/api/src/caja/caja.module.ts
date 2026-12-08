import { Module } from '@nestjs/common';
import { CajaController } from './caja.controller.js';
import { CierresService } from './cierres.service.js';
import { RecaudosService } from './recaudos.service.js';

@Module({
  controllers: [CajaController],
  providers: [RecaudosService, CierresService],
})
export class CajaModule {}
