import Papa from 'papaparse';
import { catalogDefinition, type CatalogType } from './catalog-definitions.js';

export interface CatalogItem {
  codigo: string;
  nombre: string;
  /** Catalog-specific columns, by Prisma field name. */
  extra: Record<string, string>;
  /** Any other column of the official file, kept as-is. */
  datos: Record<string, string> | null;
}

export interface RowError {
  /** Line number in the file (1 = header). */
  fila: number;
  campo: string;
  mensaje: string;
}

/** "Código Habilitación" → "codigo_habilitacion". */
export function normalizeHeader(header: string): string {
  return header
    .replace(/^﻿/, '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
}

/** Parses and validates a whole catalog file. Nothing is written while `errors` is not empty. */
export function parseCatalogFile(tipo: CatalogType, content: string): { items: CatalogItem[]; errors: RowError[] } {
  const def = catalogDefinition(tipo);
  const parsed = Papa.parse<Record<string, string>>(content.replace(/^﻿/, ''), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: normalizeHeader,
  });

  const errors: RowError[] = [];
  const headers = parsed.meta.fields ?? [];
  for (const required of ['codigo', 'nombre', ...def.extra.filter((c) => c.required).map((c) => c.header)]) {
    if (!headers.includes(required)) errors.push({ fila: 1, campo: required, mensaje: 'Falta la columna obligatoria.' });
  }
  if (errors.length > 0) return { items: [], errors };
  if (parsed.data.length === 0) return { items: [], errors: [{ fila: 1, campo: '', mensaje: 'El archivo no tiene filas.' }] };

  const known = new Set(['codigo', 'nombre', ...def.extra.map((c) => c.header)]);
  const firstLine = new Map<string, number>();
  const items: CatalogItem[] = [];

  parsed.data.forEach((row, index) => {
    const fila = index + 2;
    const codigo = (row.codigo ?? '').trim().toUpperCase();
    const nombre = (row.nombre ?? '').trim();
    const rowErrors: RowError[] = [];

    if (!codigo) rowErrors.push({ fila, campo: 'codigo', mensaje: 'El código es obligatorio.' });
    else if (firstLine.has(codigo)) {
      rowErrors.push({ fila, campo: 'codigo', mensaje: `Código repetido en el archivo (fila ${firstLine.get(codigo)}).` });
    } else if (!def.codigo.test(codigo)) {
      rowErrors.push({ fila, campo: 'codigo', mensaje: `Formato de código inválido: ${codigo}.` });
    }
    if (!nombre) rowErrors.push({ fila, campo: 'nombre', mensaje: 'El nombre es obligatorio.' });

    const extra: Record<string, string> = {};
    for (const col of def.extra) {
      const value = (row[col.header] ?? '').trim();
      if (!value) {
        if (col.required) rowErrors.push({ fila, campo: col.header, mensaje: 'El valor es obligatorio.' });
        continue;
      }
      if (col.pattern && !col.pattern.test(value)) {
        rowErrors.push({ fila, campo: col.header, mensaje: `Valor inválido: ${value}.` });
        continue;
      }
      extra[col.field] = value;
    }

    const datos: Record<string, string> = {};
    for (const [key, value] of Object.entries(row)) {
      if (!known.has(key) && key && value?.trim()) datos[key] = value.trim();
    }

    if (codigo && !firstLine.has(codigo)) firstLine.set(codigo, fila);
    if (rowErrors.length > 0) errors.push(...rowErrors);
    else items.push({ codigo, nombre, extra, datos: Object.keys(datos).length > 0 ? datos : null });
  });

  return { items, errors };
}
