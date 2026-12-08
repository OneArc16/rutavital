import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import pg from 'pg';
import { ensureAppRole } from '../../prisma/ensure-app-role.js';

function testDbName(url: string): string {
  const name = new URL(url).pathname.slice(1);
  if (!/^[a-z0-9_]+_test$/.test(name)) {
    throw new Error(`Refusing to run e2e tests against "${name}": name must end in _test`);
  }
  return name;
}

/**
 * Recreates the integration-test database from scratch on every run, applies
 * all migrations as the owner and creates the least-privilege API role.
 * Never touches the development database.
 */
export default async function setup(): Promise<void> {
  const ownerUrl = process.env.TEST_DATABASE_MIGRATION_URL;
  const appUrl = process.env.TEST_DATABASE_URL;
  const { APP_DB_USER, APP_DB_PASSWORD } = process.env;
  if (!ownerUrl || !appUrl || !APP_DB_USER || !APP_DB_PASSWORD) {
    throw new Error('TEST_DATABASE_MIGRATION_URL, TEST_DATABASE_URL, APP_DB_USER and APP_DB_PASSWORD must be set');
  }
  const dbName = testDbName(ownerUrl);
  if (testDbName(appUrl) !== dbName) throw new Error('TEST_DATABASE_URL and TEST_DATABASE_MIGRATION_URL differ');
  if (new URL(appUrl).username !== APP_DB_USER) throw new Error('TEST_DATABASE_URL must use APP_DB_USER');

  const admin = new URL(ownerUrl);
  admin.pathname = '/postgres';
  admin.search = '';
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const db = client.escapeIdentifier(dbName);
    await client.query(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`);
    await client.query(`CREATE DATABASE ${db}`);
  } finally {
    await client.end();
  }

  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    cwd: resolve(import.meta.dirname, '../..'),
    env: { ...process.env, DATABASE_MIGRATION_URL: ownerUrl },
    stdio: 'pipe',
  });
  await ensureAppRole(ownerUrl, APP_DB_USER, APP_DB_PASSWORD);
}
