import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccessController } from './access.controller.js';
import { AccessService } from './access.service.js';
import { PermissionsGuard } from './permissions.guard.js';

/** Must be imported after AuthModule: global guards run in registration order. */
@Module({
  controllers: [AccessController],
  providers: [AccessService, { provide: APP_GUARD, useClass: PermissionsGuard }],
  exports: [AccessService],
})
export class AccessModule {}
