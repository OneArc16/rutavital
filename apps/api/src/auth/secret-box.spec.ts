import { randomBytes } from 'node:crypto';
import { SecretBox } from './secret-box.js';

const key = () => randomBytes(32).toString('base64');

describe('SecretBox (S5: TOTP secrets encrypted at rest)', () => {
  it('round-trips a secret and never stores it in clear text', () => {
    const box = new SecretBox(key());
    const sealed = box.seal('NDMV5FPNJMHXLJ6SKZJZ4XMPUJH2DC22');

    expect(sealed.startsWith('v1.')).toBe(true);
    expect(sealed).not.toContain('NDMV5FPNJMHXLJ6SKZJZ4XMPUJH2DC22');
    expect(box.open(sealed)).toBe('NDMV5FPNJMHXLJ6SKZJZ4XMPUJH2DC22');
  });

  it('uses a fresh nonce every time', () => {
    const box = new SecretBox(key());
    expect(box.seal('same')).not.toBe(box.seal('same'));
  });

  it('rejects tampered ciphertext', () => {
    const box = new SecretBox(key());
    const [v, iv, tag, data] = box.seal('secret').split('.');
    const flipped = Buffer.from(data, 'base64url');
    flipped[0] ^= 0xff;
    expect(() => box.open([v, iv, tag, flipped.toString('base64url')].join('.'))).toThrow();
  });

  it('rejects a value sealed with another key', () => {
    const sealed = new SecretBox(key()).seal('secret');
    expect(() => new SecretBox(key()).open(sealed)).toThrow();
  });

  it('requires a 32-byte key', () => {
    expect(() => new SecretBox(randomBytes(16).toString('base64'))).toThrow(
      'TOTP_ENCRYPTION_KEY must be 32 bytes encoded in base64',
    );
  });
});
