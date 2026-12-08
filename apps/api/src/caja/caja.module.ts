import { Module } from '@nestjs/common';
import { CajaController } from './caja.controller.js';
import { RecaudosService } from './recaudos.service.js';

@Module({
  controllers: [CajaController],
  providers: [RecaudosService],
})
export class CajaModule {}
