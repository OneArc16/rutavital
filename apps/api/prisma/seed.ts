import { resolve } from 'node:path';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { PERMISSIONS, ROLES } from '../src/access/role-permissions.js';
import { seedAccess } from '../src/access/seed-access.js';
import { createPrismaAdapter } from '../src/prisma/prisma.service.js';

process.loadEnvFile(resolve(import.meta.dirname, '../../../.env'));

const prisma = new PrismaClient({ adapter: createPrismaAdapter(process.env.DATABASE_MIGRATION_URL) });

try {
  await seedAccess(prisma);
  console.log(`Seeded ${Object.keys(PERMISSIONS).length} permissions and ${Object.keys(ROLES).length} roles`);
} finally {
  await prisma.$disconnect();
}
