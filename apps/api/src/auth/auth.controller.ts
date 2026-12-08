import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { REFRESH_COOKIE, REFRESH_COOKIE_PATH } from './auth.constants.js';
import { AuthService, type IssuedSession } from './auth.service.js';
import {
  AllowPendingMfaSetup,
  AllowPendingPasswordChange,
  CurrentAuth,
  Public,
  requestMeta,
  type AuthContext,
} from './decorators.js';

const loginSchema = z.object({
  usuario: z.string().trim().min(1).max(100),
  password: z.string().min(1).max(256),
});

const mfaLoginSchema = z.object({
  desafio: z.string().min(1).max(2048),
  codigo: z.string().regex(/^\d{6}$/),
});

const changePasswordSchema = z.object({
  actual: z.string().min(1).max(256),
  nueva: z.string().min(1).max(256),
});

export function setRefreshCookie(res: Response, session: IssuedSession): void {
  res.cookie(REFRESH_COOKIE, session.refreshToken, {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
    expires: session.refreshExpires,
  });
}

export function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE, { httpOnly: true, secure: true, sameSite: 'strict', path: REFRESH_COOKIE_PATH });
}

/** The refresh token travels only in the HttpOnly cookie, never in the body. */
function publicView({ accessToken, expiresIn, debeCambiarContrasena, configurar2fa }: IssuedSession) {
  return { accessToken, expiresIn, debeCambiarContrasena, configurar2fa };
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('login')
  @HttpCode(200)
  async login(
    @Body({ schema: loginSchema }) body: z.infer<typeof loginSchema>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.auth.login(body.usuario, body.password, requestMeta(req));
    if ('requiere2fa' in result) return result;
    setRefreshCookie(res, result);
    return publicView(result);
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('login/2fa')
  @HttpCode(200)
  async loginWithMfa(
    @Body({ schema: mfaLoginSchema }) body: z.infer<typeof mfaLoginSchema>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const session = await this.auth.loginWithMfa(body.desafio, body.codigo, requestMeta(req));
    setRefreshCookie(res, session);
    return publicView(session);
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const cookies = req.cookies as Record<string, string | undefined>;
    const session = await this.auth.refresh(cookies[REFRESH_COOKIE]);
    setRefreshCookie(res, session);
    return publicView(session);
  }

  @AllowPendingPasswordChange()
  @AllowPendingMfaSetup()
  @Post('logout')
  @HttpCode(204)
  async logout(@CurrentAuth() auth: AuthContext, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(auth.usuarioId, auth.sesionId, requestMeta(req));
    clearRefreshCookie(res);
  }

  @AllowPendingPasswordChange()
  @AllowPendingMfaSetup()
  @Post('change-password')
  @HttpCode(204)
  async changePassword(
    @CurrentAuth() auth: AuthContext,
    @Body({ schema: changePasswordSchema }) body: z.infer<typeof changePasswordSchema>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.auth.changePassword(auth.usuarioId, body.actual, body.nueva, requestMeta(req));
    clearRefreshCookie(res);
  }

  @Get('me')
  me(@CurrentAuth() auth: AuthContext) {
    return this.auth.profile(auth.usuarioId);
  }
}
