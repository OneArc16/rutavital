import { Injectable, OnModuleDestroy } from '@nestjs/common';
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

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    super({ adapter: createPrismaAdapter(process.env.DATABASE_URL) });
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
