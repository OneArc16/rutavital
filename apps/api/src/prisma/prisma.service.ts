import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type Prisma } from '../generated/prisma/client.js';

/**
 * Pins the session timezone to UTC. @prisma/adapter-pg sends DateTime values
 * as UTC wall-clock time without an offset, so any other session timezone
 * (docker-compose runs PostgreSQL in America/Bogota) would shift every stored
 * instant, including the append-only audit trail.
 */
export function createPrismaAdapter(connectionString: string | undefined): PrismaPg {
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  return new PrismaPg({ connectionString, options: '-c TimeZone=UTC' });
}

/**
 * Fails fast if a client runs with owner or superuser rights (for example an
 * old .env where DATABASE_URL still points at the owner): those can disable
 * the audit triggers and Row Level Security.
 */
export async function assertLeastPrivilege(client: PrismaClient): Promise<void> {
  const [row] = await client.$queryRaw<{ privileged: boolean }[]>`
    SELECT r.rolsuper OR r.rolbypassrls OR EXISTS (
      SELECT 1 FROM pg_tables t WHERE t.schemaname = 'public' AND t.tableowner = current_user
    ) AS privileged
    FROM pg_roles r WHERE r.rolname = current_user`;
  if (!row || row.privileged) {
    throw new Error('DATABASE_URL must use the least-privilege API role (pnpm db:app-role), not the owner or a superuser');
  }
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super({ adapter: createPrismaAdapter(process.env.DATABASE_URL) });
  }

  async onModuleInit(): Promise<void> {
    await assertLeastPrivilege(this);
  }

  /**
   * Runs `fn` in a transaction scoped to one sede: Row Level Security policies
   * (`sede_id = app_sede_actual()`) only see and accept that sede's rows.
   * Every query on operational, per-sede tables must go through here.
   */
  withSede<T>(sedeId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.sede_id', ${sedeId}, true)`;
      return fn(tx);
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
