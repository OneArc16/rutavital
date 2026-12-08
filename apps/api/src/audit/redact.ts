const REDACTED = '[REDACTED]';

// Compared after lowercasing and removing "_" so passwordHash, password_hash and PASSWORD all match.
const SECRET_KEYS = new Set([
  'password',
  'passwordhash',
  'refreshhash',
  'refreshtoken',
  'token',
  'accesstoken',
  'secret',
  'totpsecret',
  'totpsecretcifrado',
  'otpauthuri',
  'desafio',
]);

function isSecretKey(key: string): boolean {
  return SECRET_KEYS.has(key.toLowerCase().replaceAll('_', ''));
}

/** Returns a deep copy with secret values masked, so audit snapshots never store credentials. */
export function redactSecrets<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => redactSecrets(item)) as T;
  if (value === null || typeof value !== 'object' || value instanceof Date) return value;

  const copy: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value)) {
    copy[key] = isSecretKey(key) ? REDACTED : redactSecrets(inner);
  }
  return copy as T;
}
