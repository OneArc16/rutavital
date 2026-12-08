import { validatePassword } from './password-policy.js';

const ctx = { usuario: 'mgarcia' };

describe('validatePassword (S4)', () => {
  it('accepts a long, uncommon password', () => {
    expect(validatePassword('Rio-Cauca-azul-2026', ctx)).toEqual([]);
  });

  it('rejects passwords shorter than 12 characters', () => {
    expect(validatePassword('Corta-2026', ctx)).toContain('La contraseña debe tener al menos 12 caracteres.');
  });

  it('accepts exactly 12 characters', () => {
    expect(validatePassword('Xq7-lmno-Pz2', ctx)).toEqual([]);
  });

  it('rejects common passwords regardless of case', () => {
    expect(validatePassword('Password1234', ctx)).toContain('La contraseña es demasiado común.');
    expect(validatePassword('CONTRASEÑA123', ctx)).toContain('La contraseña es demasiado común.');
  });

  it('rejects a single repeated character or a plain digit sequence', () => {
    expect(validatePassword('aaaaaaaaaaaaaa', ctx)).toContain('La contraseña es demasiado común.');
    expect(validatePassword('123456789012', ctx)).toContain('La contraseña es demasiado común.');
  });

  it('rejects passwords that contain the username', () => {
    expect(validatePassword('MGarcia-segura-99', ctx)).toContain(
      'La contraseña no puede contener el nombre de usuario.',
    );
  });

  it('rejects passwords longer than 128 characters', () => {
    expect(validatePassword('x'.repeat(100) + 'Yz-9'.repeat(8), ctx)).toContain(
      'La contraseña no puede superar 128 caracteres.',
    );
  });
});
