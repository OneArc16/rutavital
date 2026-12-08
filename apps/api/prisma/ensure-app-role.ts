import { resolve } from 'node:path';
import pg from 'pg';

/**
 * Creates or updates the login role the API connects with (APP_DB_USER), as a
 * member of the `rutavital_app` group created by the migrations. Run it with the
 * owner connection after `prisma migrate`. Idempotent; also rotates the password.
 */
export async function ensureAppRole(ownerUrl: string, user: string, password: string): Promise<void> {
  if (!/^[a-z_][a-z0-9_]*$/.test(user)) throw new Error(`Invalid APP_DB_USER: ${user}`);
  if (password.length < 16) throw new Error('APP_DB_PASSWORD must be at least 16 characters');

  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    const role = client.escapeIdentifier(user);
    const secret = client.escapeLiteral(password);
    const { rowCount } = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [user]);
    const options = 'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT NOBYPASSRLS';
    await client.query(
      rowCount
        ? `ALTER ROLE ${role} ${options} PASSWORD ${secret}`
        : `CREATE ROLE ${role} ${options} PASSWORD ${secret}`,
    );
    await client.query(`GRANT rutavital_app TO ${role}`);
    const db = client.escapeIdentifier(new URL(ownerUrl).pathname.slice(1));
    await client.query(`GRANT CONNECT ON DATABASE ${db} TO ${role}`);
  } finally {
    await client.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.loadEnvFile(resolve(import.meta.dirname, '../../../.env'));
  const { DATABASE_MIGRATION_URL, APP_DB_USER, APP_DB_PASSWORD } = process.env;
  if (!DATABASE_MIGRATION_URL || !APP_DB_USER || !APP_DB_PASSWORD) {
    throw new Error('DATABASE_MIGRATION_URL, APP_DB_USER and APP_DB_PASSWORD must be set');
  }
  await ensureAppRole(DATABASE_MIGRATION_URL, APP_DB_USER, APP_DB_PASSWORD);
  console.log(`App role ${APP_DB_USER} ready`);
}
