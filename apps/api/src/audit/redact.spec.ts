import { redactSecrets } from './redact.js';

describe('redactSecrets', () => {
  it('masks secret fields at any depth and keeps the rest', () => {
    const input = {
      usuario: 'jdoe',
      passwordHash: '$argon2id$...',
      sesion: { refreshHash: 'abc', ip: '10.0.0.1' },
      factores: [{ totpSecret: 'JBSWY3DP', tipo: 'totp' }],
    };

    expect(redactSecrets(input)).toEqual({
      usuario: 'jdoe',
      passwordHash: '[REDACTED]',
      sesion: { refreshHash: '[REDACTED]', ip: '10.0.0.1' },
      factores: [{ totpSecret: '[REDACTED]', tipo: 'totp' }],
    });
  });

  it('matches secret keys case-insensitively and in snake_case', () => {
    expect(redactSecrets({ PASSWORD: 'x', refresh_token: 'y', password_hash: 'z' })).toEqual({
      PASSWORD: '[REDACTED]',
      refresh_token: '[REDACTED]',
      password_hash: '[REDACTED]',
    });
  });

  it('does not mutate the input', () => {
    const input = { password: 'secret' };
    redactSecrets(input);
    expect(input.password).toBe('secret');
  });

  it('passes through null, undefined, primitives and dates', () => {
    const date = new Date('2026-12-07T10:00:00Z');
    expect(redactSecrets(null)).toBeNull();
    expect(redactSecrets(undefined)).toBeUndefined();
    expect(redactSecrets(42)).toBe(42);
    expect(redactSecrets({ fecha: date })).toEqual({ fecha: date });
  });
});
