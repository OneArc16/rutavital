import type { PrismaClient } from '../generated/prisma/client.js';
import { PERMISSIONS, ROLES } from './role-permissions.js';

/** Idempotent: upserts the default catalog; never removes grants an admin added. */
export async function seedAccess(prisma: PrismaClient): Promise<void> {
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
}
