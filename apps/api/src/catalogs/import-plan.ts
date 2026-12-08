import { isDeepStrictEqual } from 'node:util';
import type { CatalogItem } from './catalog-file.js';

export interface ExistingItem extends CatalogItem {
  activo: boolean;
}

export interface ImportPlan {
  crear: CatalogItem[];
  /** Changed or reactivated codes. */
  actualizar: CatalogItem[];
  /** Active codes missing from the new file: inactivated, never deleted. */
  inactivar: string[];
  sinCambios: number;
}

/** Compares the current catalog with a new official file. Pure: no I/O. */
export function planImport(current: ExistingItem[], incoming: CatalogItem[]): ImportPlan {
  const byCode = new Map(current.map((c) => [c.codigo, c]));
  const incomingCodes = new Set(incoming.map((i) => i.codigo));
  const plan: ImportPlan = { crear: [], actualizar: [], inactivar: [], sinCambios: 0 };

  for (const item of incoming) {
    const prev = byCode.get(item.codigo);
    if (!prev) plan.crear.push(item);
    else if (
      !prev.activo ||
      prev.nombre !== item.nombre ||
      !isDeepStrictEqual(prev.extra, item.extra) ||
      !isDeepStrictEqual(prev.datos ?? null, item.datos ?? null)
    ) {
      plan.actualizar.push(item);
    } else plan.sinCambios += 1;
  }

  for (const prev of current) {
    if (prev.activo && !incomingCodes.has(prev.codigo)) plan.inactivar.push(prev.codigo);
  }
  return plan;
}
