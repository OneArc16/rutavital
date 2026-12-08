import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { clearRefreshCookie } from './auth.controller.js';
import { AllowPendingMfaSetup, CurrentAuth, requestMeta, type AuthContext } from './decorators.js';
import { MfaService } from './mfa.service.js';
import { SessionService } from './session.service.js';

const confirmSchema = z.object({ codigo: z.string().regex(/^\d{6}$/) });

/** TOTP enrollment. Login with a code lives in AuthController (`POST /auth/login/2fa`). */
@Controller('auth/2fa')
export class MfaController {
  constructor(
    private readonly mfa: MfaService,
    private readonly sessions: SessionService,
  ) {}

  /** Returns the secret and an otpauth:// URI for the authenticator app (the web renders the QR). */
  @AllowPendingMfaSetup()
  @Post('setup')
  @HttpCode(200)
  setup(@CurrentAuth() auth: AuthContext, @Req() req: Request) {
    return this.mfa.startSetup(auth.usuarioId, requestMeta(req));
  }

  /** Activates 2FA and closes every session: the user signs in again with the code. */
  @AllowPendingMfaSetup()
  @Post('confirm')
  @HttpCode(204)
  async confirm(
    @CurrentAuth() auth: AuthContext,
    @Body({ schema: confirmSchema }) body: z.infer<typeof confirmSchema>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const meta = requestMeta(req);
    await this.mfa.confirmSetup(auth.usuarioId, body.codigo, meta);
    await this.sessions.revokeAll(auth.usuarioId, 'activacion_2fa', auth.usuarioId, meta);
    clearRefreshCookie(res);
  }
}
