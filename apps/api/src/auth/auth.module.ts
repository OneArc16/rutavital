import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { ACCESS_AUDIENCE, ACCESS_TOKEN_TTL } from './auth.constants.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { MfaController } from './mfa.controller.js';
import { MfaService } from './mfa.service.js';
import { SessionService } from './session.service.js';
import { SessionStore } from './session-store.js';

function jwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error('JWT_SECRET must be set and at least 32 characters long');
  return secret;
}

@Module({
  imports: [
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: jwtSecret(),
        // Defaults describe access tokens; the 2FA challenge overrides audience and lifetime.
        signOptions: { expiresIn: ACCESS_TOKEN_TTL, algorithm: 'HS256', audience: ACCESS_AUDIENCE },
        verifyOptions: { algorithms: ['HS256'], audience: ACCESS_AUDIENCE },
      }),
    }),
    ThrottlerModule.forRootAsync({
      useFactory: () => [{ ttl: 60_000, limit: Number(process.env.LOGIN_THROTTLE_LIMIT ?? 10) }],
    }),
  ],
  controllers: [AuthController, MfaController],
  providers: [AuthService, MfaService, SessionService, SessionStore, { provide: APP_GUARD, useClass: AuthGuard }],
  exports: [SessionService],
})
export class AuthModule {}
