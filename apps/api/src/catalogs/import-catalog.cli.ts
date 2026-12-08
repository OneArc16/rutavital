import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { AuditService } from '../audit/audit.service.js';
import { PrismaClient } from '../generated/prisma/client.js';
import { createPrismaAdapter, type PrismaService } from '../prisma/prisma.service.js';
import { CATALOGS, type CatalogType } from './catalog-definitions.js';
import { CatalogImportError, importCatalog } from './catalog-importer.js';

const USAGE = `Usage: pnpm catalog:import <catalog> <file.csv> --vigente-desde YYYY-MM-DD [--encoding utf8|latin1]
Catalogs: ${Object.keys(CATALOGS).join(', ')}
The file needs the columns "codigo" and "nombre" (plus the catalog-specific ones); "," or ";" separated.`;

function fail(message: string): never {
  console.error(`${message}\n\n${USAGE}`);
  process.exit(2);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'vigente-desde': { type: 'string' }, encoding: { type: 'string', default: 'utf8' } },
});
const [tipo, file] = positionals;
if (!tipo || !file) fail('Missing catalog or file.');
if (!Object.hasOwn(CATALOGS, tipo)) fail(`Unknown catalog: ${tipo}`);
const vigencia = values['vigente-desde'];
if (!vigencia || !/^\d{4}-\d{2}-\d{2}$/.test(vigencia) || Number.isNaN(Date.parse(vigencia))) {
  fail('--vigente-desde must be a date like 2026-01-01.');
}
if (values.encoding !== 'utf8' && values.encoding !== 'latin1') fail('--encoding must be utf8 or latin1.');

process.loadEnvFile(resolve(import.meta.dirname, '../../../../.env'));
// pnpm runs this from apps/api; resolve the file from where the user typed the command.
const path = resolve(process.env.INIT_CWD ?? process.cwd(), file);
const contenido = new TextDecoder(values.encoding === 'latin1' ? 'latin1' : 'utf-8').decode(readFileSync(path));

// Runs as the API role (DATABASE_URL), like any other change, and is audited.
const prisma = new PrismaClient({ adapter: createPrismaAdapter(process.env.DATABASE_URL) });
try {
  const summary = await importCatalog(prisma, new AuditService(prisma as unknown as PrismaService), {
    tipo: tipo as CatalogType,
    contenido,
    archivo: basename(path),
    vigenteDesde: new Date(`${vigencia}T00:00:00Z`),
  });
  console.log(`${tipo}: ${JSON.stringify(summary)}`);
} catch (error) {
  if (!(error instanceof CatalogImportError)) throw error;
  console.error(error.message);
  for (const e of error.errores.slice(0, 50)) console.error(`  fila ${e.fila} · ${e.campo}: ${e.mensaje}`);
  if (error.errores.length > 50) console.error(`  … y ${error.errores.length - 50} más`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
