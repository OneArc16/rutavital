import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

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

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
