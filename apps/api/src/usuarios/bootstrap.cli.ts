import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { AuditService } from '../audit/audit.service.js';
import { PrismaClient } from '../generated/prisma/client.js';
import { createPrismaAdapter, type PrismaService } from '../prisma/prisma.service.js';
import { BootstrapError, bootstrapAdmin, type BootstrapInput } from './bootstrap.js';

const FLAGS = {
  'institucion-nit': 'institucionNit',
  'institucion-nombre': 'institucionNombre',
  'prestador-reps': 'prestadorReps',
  'sede-nombre': 'sedeNombre',
  'sede-reps': 'sedeReps',
  municipio: 'municipio',
  usuario: 'usuario',
  email: 'email',
  nombres: 'nombres',
  apellidos: 'apellidos',
} as const satisfies Record<string, keyof BootstrapInput>;

const USAGE = `Usage: pnpm admin:bootstrap ${Object.keys(FLAGS)
  .map((f) => `--${f} <value>`)
  .join(' ')}
Creates the institution, its first sede and the first administrador. Runs only while no active administrador exists.
Load DIVIPOLA first (pnpm catalog:import divipola <file>).`;

const { values } = parseArgs({
  options: Object.fromEntries(Object.keys(FLAGS).map((f) => [f, { type: 'string' as const }])),
});
const missing = Object.keys(FLAGS).filter((f) => !values[f]?.trim());
if (missing.length > 0) {
  console.error(`Missing: ${missing.map((m) => `--${m}`).join(', ')}\n\n${USAGE}`);
  process.exit(2);
}
const input = Object.fromEntries(
  Object.entries(FLAGS).map(([flag, key]) => [key, String(values[flag]).trim()]),
) as unknown as BootstrapInput;
input.usuario = input.usuario.toLowerCase();

process.loadEnvFile(resolve(import.meta.dirname, '../../../../.env'));
const prisma = new PrismaClient({ adapter: createPrismaAdapter(process.env.DATABASE_URL) });
try {
  const { contrasenaTemporal } = await bootstrapAdmin(prisma, new AuditService(prisma as unknown as PrismaService), input);
  console.log(`Administrador "${input.usuario}" creado.`);
  console.log(`Contraseña temporal (se muestra una sola vez): ${contrasenaTemporal}`);
  console.log('En el primer ingreso debe cambiarla y configurar la verificación en dos pasos.');
} catch (error) {
  if (!(error instanceof BootstrapError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
