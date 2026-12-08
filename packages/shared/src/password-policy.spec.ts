import { validatePassword } from './password-policy.js';

const ctx = { usuario: 'mgarcia' };

describe('validatePassword (S4)', () => {
  it('accepts a long, uncommon password', () => {
    expect(validatePassword('Rio-Cauca-azul-2026', ctx)).toEqual([]);
  });

  it('rejects passwords shorter than 8 characters', () => {
    expect(validatePassword('Cort-26', ctx)).toContain('La contraseña debe tener al menos 8 caracteres.');
  });

  it('accepts exactly 8 characters', () => {
    expect(validatePassword('Xq7-lmn2', ctx)).toEqual([]);
  });

  it('rejects common passwords regardless of case', () => {
    expect(validatePassword('Password1234', ctx)).toContain('La contraseña es demasiado común.');
    expect(validatePassword('CONTRASEÑA123', ctx)).toContain('La contraseña es demasiado común.');
  });

  it('rejects common passwords of 8 to 11 characters, now allowed by length', () => {
    for (const comun of ['password', 'Password1', 'contraseña', 'Colombia', 'qwerty123', 'admin123', 'bienvenido', 'iloveyou']) {
      expect(validatePassword(comun, ctx)).toContain('La contraseña es demasiado común.');
    }
    expect(validatePassword('12345678', ctx)).toContain('La contraseña es demasiado común.');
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
