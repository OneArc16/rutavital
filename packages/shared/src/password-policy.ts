/** User decision 2026-12-08 (the plan said 12): see odd/tasks/fase-1-base.md, Log L20. */
const MIN_LENGTH = 8;
const MAX_LENGTH = 128; // bounds hashing cost

/**
 * Common passwords that pass the length rule. Shorter ones are already rejected by MIN_LENGTH.
 * Compared lowercased. Extend this list rather than weakening the length rule.
 */
const COMMON = new Set([
  // 8 to 11 characters
  'password',
  'password1',
  'password12',
  'password123',
  'passw0rd',
  'contraseña',
  'contrasena',
  'contraseña1',
  'contrasena1',
  'qwerty123',
  'qwertyuiop',
  'asdfghjkl',
  'abc12345',
  'abcd1234',
  'iloveyou',
  'iloveyou1',
  'teamo123',
  'colombia',
  'colombia1',
  'colombia123',
  'bogota123',
  'medellin',
  'bienvenido',
  'bienvenido1',
  'admin123',
  'admin1234',
  'rutavital',
  'rutavital1',
  'cambiar123',
  'cambiame',
  'temporal',
  'temporal1',
  'medico123',
  'hospital1',
  'salud123',
  'sunshine',
  'princess',
  'football',
  'superman',
  'welcome1',
  'letmein1',
  'monkey123',
  'dragon123',
  // 12 or more characters
  'password1234',
  'password12345',
  'password123456',
  'passwordpassword',
  'contraseña123',
  'contraseña1234',
  'contrasena123',
  'contrasena1234',
  'qwertyuiop12',
  'qwertyuiopasdf',
  'qwerty123456',
  'asdfghjklñ12',
  'abc123abc123',
  'iloveyou1234',
  'administrador',
  'administrador1',
  'administrador123',
  'colombia1234',
  'colombia12345',
  'bienvenido123',
  'bienvenido1234',
  'rutavital123',
  'rutavital2026',
  'cambiar12345',
  'cambiame1234',
  'temporal1234',
  'medico123456',
  'enfermeria123',
  'hospital1234',
]);

function isTrivialPattern(password: string): boolean {
  if (/^(.)\1+$/.test(password)) return true;
  const digits = '01234567890123456789';
  return /^\d+$/.test(password) && (digits.includes(password) || '98765432109876543210'.includes(password));
}

export interface PasswordContext {
  usuario: string;
}

/** Returns user-facing error messages; an empty list means the password is acceptable. */
export function validatePassword(password: string, ctx: PasswordContext): string[] {
  const errors: string[] = [];
  const lower = password.toLowerCase();

  if (password.length < MIN_LENGTH) errors.push(`La contraseña debe tener al menos ${MIN_LENGTH} caracteres.`);
  if (password.length > MAX_LENGTH) errors.push(`La contraseña no puede superar ${MAX_LENGTH} caracteres.`);
  if (COMMON.has(lower) || isTrivialPattern(password)) errors.push('La contraseña es demasiado común.');
  if (ctx.usuario.length >= 3 && lower.includes(ctx.usuario.toLowerCase())) {
    errors.push('La contraseña no puede contener el nombre de usuario.');
  }
  return errors;
}
