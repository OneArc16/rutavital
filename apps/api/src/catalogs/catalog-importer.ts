import type { AuditService } from '../audit/audit.service.js';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import { catalogDefinition, type CatalogType } from './catalog-definitions.js';
import { parseCatalogFile, type CatalogItem, type RowError } from './catalog-file.js';
import { planImport, type ExistingItem } from './import-plan.js';

export class CatalogImportError extends Error {
  constructor(readonly errores: RowError[]) {
    super(`El archivo tiene ${errores.length} error(es); no se guardó nada.`);
  }
}

export interface CatalogImportInput {
  tipo: CatalogType;
  contenido: string;
  /** File name, for the audit trail. */
  archivo: string;
  /** Date the official file takes effect (UTC midnight). */
  vigenteDesde: Date;
  usuarioId?: string | null;
}

export interface CatalogImportSummary {
  creados: number;
  actualizados: number;
  inactivados: number;
  sinCambios: number;
}

/** The six catalog delegates share this shape; the definition picks the model. */
interface CatalogDelegate {
  findMany(args: object): Promise<Record<string, unknown>[]>;
  createMany(args: { data: object[] }): Promise<{ count: number }>;
  update(args: { where: { codigo: string }; data: object }): Promise<unknown>;
  updateMany(args: { where: object; data: object }): Promise<{ count: number }>;
}

const IMPORT_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * Loads an official catalog file atomically: either every row is valid and the
 * whole file is applied, or nothing is written. Codes missing from the new file
 * are inactivated (vigente_hasta), never deleted: old records still use them.
 */
export async function importCatalog(
  prisma: PrismaClient,
  audit: AuditService,
  input: CatalogImportInput,
): Promise<CatalogImportSummary> {
  const def = catalogDefinition(input.tipo);
  const { items, errors } = parseCatalogFile(input.tipo, input.contenido);
  if (errors.length > 0) throw new CatalogImportError(errors);

  const extraFields = def.extra.map((c) => c.field);
  const toRow = (item: CatalogItem) => ({
    nombre: item.nombre,
    datos: (item.datos ?? undefined) as Prisma.InputJsonValue | undefined,
    ...Object.fromEntries(extraFields.map((f) => [f, item.extra[f] ?? null])),
  });

  const summary = await prisma.$transaction(
    async (tx) => {
      const delegate = tx[def.model] as unknown as CatalogDelegate;
      const current = await delegate.findMany({});
      const existing: ExistingItem[] = current.map((row) => ({
        codigo: row.codigo as string,
        nombre: row.nombre as string,
        activo: row.activo as boolean,
        datos: (row.datos as Record<string, string> | null) ?? null,
        extra: Object.fromEntries(extraFields.filter((f) => row[f] != null).map((f) => [f, String(row[f])])),
      }));
      const wasInactive = new Set(existing.filter((e) => !e.activo).map((e) => e.codigo));
      const plan = planImport(existing, items);

      if (plan.crear.length > 0) {
        await delegate.createMany({
          data: plan.crear.map((item) => ({ codigo: item.codigo, vigenteDesde: input.vigenteDesde, ...toRow(item) })),
        });
      }
      for (const item of plan.actualizar) {
        const reactivated = wasInactive.has(item.codigo);
        await delegate.update({
          where: { codigo: item.codigo },
          data: {
            ...toRow(item),
            activo: true,
            vigenteHasta: null,
            ...(reactivated ? { vigenteDesde: input.vigenteDesde } : {}),
          },
        });
      }
      if (plan.inactivar.length > 0) {
        await delegate.updateMany({
          where: { codigo: { in: plan.inactivar } },
          data: { activo: false, vigenteHasta: input.vigenteDesde },
        });
      }

      return {
        creados: plan.crear.length,
        actualizados: plan.actualizar.length,
        inactivados: plan.inactivar.length,
        sinCambios: plan.sinCambios,
      };
    },
    { timeout: IMPORT_TIMEOUT_MS },
  );

  await audit.record({
    accion: 'importar',
    entidad: `catalogo_${input.tipo.replace('-', '_')}`,
    usuarioId: input.usuarioId ?? null,
    detalle: { archivo: input.archivo, vigenteDesde: input.vigenteDesde.toISOString().slice(0, 10), ...summary },
  });
  return summary;
}
