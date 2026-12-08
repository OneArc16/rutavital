import argon2 from 'argon2';
import { seedAccess } from '../access/seed-access.js';
import type { AuditService } from '../audit/audit.service.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { bloquearAdministradores, contrasenaTemporal } from './usuarios.service.js';

export class BootstrapError extends Error {}

export interface BootstrapInput {
  institucionNit: string;
  institucionNombre: string;
  prestadorReps: string;
  sedeNombre: string;
  sedeReps: string;
  municipio: string;
  usuario: string;
  email: string;
  nombres: string;
  apellidos: string;
}

async function hayAdministradorActivo(db: Pick<PrismaClient, 'usuarioRolSede'>): Promise<boolean> {
  const admins = await db.usuarioRolSede.count({
    where: { rol: { codigo: 'administrador' }, usuario: { activo: true }, sede: { activa: true } },
  });
  return admins > 0;
}

/**
 * Creates the institution, its first sede and the first administrador.
 * Refuses once any active administrador exists, so it cannot become a back
 * door. The administrador must change the temporary password and enroll 2FA
 * at first login.
 */
export async function bootstrapAdmin(
  prisma: PrismaClient,
  audit: AuditService,
  input: BootstrapInput,
): Promise<{ usuarioId: string; contrasenaTemporal: string }> {
  // Refuse before touching anything: a refused bootstrap must change no data.
  if (await hayAdministradorActivo(prisma)) throw new BootstrapError('Ya existe un administrador activo.');
  await seedAccess(prisma);
  const temporal = contrasenaTemporal();
  const passwordHash = await argon2.hash(temporal, { type: argon2.argon2id });

  const usuarioId = await prisma.$transaction(async (tx) => {
    await bloquearAdministradores(tx);
    if (await hayAdministradorActivo(tx)) throw new BootstrapError('Ya existe un administrador activo.');

    const municipio = await tx.catalogoDivipola.findFirst({ where: { codigo: input.municipio, activo: true } });
    if (!municipio) {
      throw new BootstrapError(
        `El municipio ${input.municipio} no está en DIVIPOLA. Cargue el catálogo primero: pnpm catalog:import divipola <archivo>.`,
      );
    }

    const institucion = await tx.institucion.upsert({
      where: { nit: input.institucionNit },
      update: {},
      create: { nit: input.institucionNit, razonSocial: input.institucionNombre, codigoPrestadorReps: input.prestadorReps },
    });
    const sede = await tx.sede.create({
      data: {
        institucionId: institucion.id,
        nombre: input.sedeNombre,
        codigoHabilitacionReps: input.sedeReps,
        municipioDivipola: input.municipio,
      },
    });
    const rol = await tx.rol.findUniqueOrThrow({ where: { codigo: 'administrador' } });
    const usuario = await tx.usuario.create({
      data: {
        usuario: input.usuario,
        email: input.email,
        nombres: input.nombres,
        apellidos: input.apellidos,
        passwordHash,
        debeCambiarContrasena: true,
        asignaciones: { create: { rolId: rol.id, sedeId: sede.id } },
      },
    });
    return usuario.id;
  });

  await audit.record({
    accion: 'crear',
    entidad: 'usuario',
    entidadId: usuarioId,
    detalle: { origen: 'bootstrap', usuario: input.usuario, institucionNit: input.institucionNit, sede: input.sedeNombre },
  });
  return { usuarioId, contrasenaTemporal: temporal };
}
