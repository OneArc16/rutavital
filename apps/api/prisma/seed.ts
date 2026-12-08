import { resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { PERMISSIONS, ROLES } from '../src/access/role-permissions.js';

process.loadEnvFile(resolve(import.meta.dirname, '../../../.env'));

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

/** Idempotent: upserts the default catalog; never removes grants an admin added. */
async function main(): Promise<void> {
  for (const [codigo, descripcion] of Object.entries(PERMISSIONS)) {
    await prisma.permiso.upsert({ where: { codigo }, update: { descripcion }, create: { codigo, descripcion } });
  }

  for (const [codigo, { nombre, permisos }] of Object.entries(ROLES)) {
    const rol = await prisma.rol.upsert({ where: { codigo }, update: { nombre }, create: { codigo, nombre } });
    const rows = await prisma.permiso.findMany({ where: { codigo: { in: permisos } }, select: { id: true } });
    await prisma.rolPermiso.createMany({
      data: rows.map(({ id }) => ({ rolId: rol.id, permisoId: id })),
      skipDuplicates: true,
    });
  }

  console.log(`Seeded ${Object.keys(PERMISSIONS).length} permissions and ${Object.keys(ROLES).length} roles`);
}

try {
  await main();
} finally {
  await prisma.$disconnect();
}
