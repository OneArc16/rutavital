import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { APP_PIPE } from '@nestjs/core';
import { createObserveModule } from '@nestjs/observe';
import { AccessModule } from './access/access.module.js';
import { AdmisionesModule } from './admisiones/admisiones.module.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CajaModule } from './caja/caja.module.js';
import { CapitaModule } from './capita/capita.module.js';
import { HealthController } from './health/health.controller.js';
import { CitasModule } from './citas/citas.module.js';
import { CatalogosModule } from './catalogs/catalogos.controller.js';
import { ImportacionesModule } from './importaciones/importaciones.module.js';
import { PacientesModule } from './pacientes/pacientes.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { RedisModule } from './redis/redis.module.js';
import { StorageModule } from './storage/object-store.service.js';
import { TarifasModule } from './tarifas/tarifas.module.js';
import { UsuariosModule } from './usuarios/usuarios.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // Distributed tracing, auto-correlated logs, request/job metrics, error
    // telemetry, alarms, and more — out of the box. Sign up at https://observe.nestjs.com,
    // then run `npx @nestjs/observe link` to write your key pair into .env.
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
      appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
      serviceId: 'api',
    }),
    PrismaModule,
    RedisModule,
    StorageModule,
    AuditModule,
    AuthModule,
    // After AuthModule: its global guard must run before PermissionsGuard.
    AccessModule,
    PacientesModule,
    UsuariosModule,
    AdmisionesModule,
    TarifasModule,
    CajaModule,
    CapitaModule,
    ImportacionesModule,
    CatalogosModule,
    CitasModule,
  ],
  controllers: [AppController, HealthController],
  providers: [AppService, { provide: APP_PIPE, useValue: new StandardSchemaValidationPipe() }],
})
export class AppModule {}
