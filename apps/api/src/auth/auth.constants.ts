/** Session rules from the plan (S4). Values in seconds unless noted. */
export const ACCESS_TOKEN_TTL = 15 * 60;
export const INACTIVITY_TIMEOUT = 60 * 60;
export const MAX_SESSION_MS = 12 * 60 * 60 * 1000;
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MS = 15 * 60 * 1000;
/** Concurrent refreshes from two tabs within this window are not treated as token theft. */
export const REFRESH_REUSE_GRACE_MS = 30 * 1000;

export const REFRESH_COOKIE = 'rv_refresh';
export const REFRESH_COOKIE_PATH = '/auth';

export const MESSAGES = {
  loginFailed: 'Usuario o contraseña incorrectos.',
  notAuthenticated: 'No autenticado.',
  sessionExpired: 'La sesión expiró. Inicie sesión de nuevo.',
  refreshConflict: 'La sesión se renovó en otra pestaña. Intente de nuevo.',
  passwordChangeRequired: 'Debe cambiar su contraseña antes de continuar.',
  wrongCurrentPassword: 'La contraseña actual no es correcta.',
} as const;
