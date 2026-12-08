import { createHash, randomBytes } from 'node:crypto';

/** 256-bit random refresh token, safe for cookies. */
export function generateRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Refresh tokens are high-entropy, so a fast hash is enough; only the hash is stored. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export interface AccessTokenClaims {
  sub: string;
  sid: string;
  ver: number;
  /** Present while the user must change the password. */
  pwd?: true;
  /** Present while a user who requires 2FA has not enrolled yet. */
  mfa?: 'setup';
}

export interface MfaChallengeClaims {
  sub: string;
  ver: number;
}
