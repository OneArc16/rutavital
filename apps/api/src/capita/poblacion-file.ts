import { esFechaValida } from '@rutavital/shared';
import Papa from 'papaparse';
import { normalizeHeader } from '../catalogs/catalog-file.js';

export interface Afiliado {
  tipoDoc: string;
  numDoc: string;
  nombres: string | null;
  fechaNacimiento: string | null;
  sexo: string | null;
  municipio: string | null;
}

const OBLIGATORIAS = ['tipo_doc', 'num_doc'];

/**
 * Parses the EPS population file (CSV, "," or ";", headers matched ignoring case
 * and accents). Returns user-facing errors as "Fila N · campo: mensaje".
 */
export function parsePoblacion(contenido: string): { afiliados: Afiliado[]; errores: string[] } {
  const parsed = Papa.parse<Record<string, string>>(contenido.replace(/^﻿/, ''), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: normalizeHeader,
  });
  const columnas = parsed.meta.fields ?? [];
  const faltantes = OBLIGATORIAS.filter((c) => !columnas.includes(c));
  if (faltantes.length > 0) return { afiliados: [], errores: faltantes.map((c) => `Falta la columna obligatoria: ${c}.`) };
  if (parsed.data.length === 0) return { afiliados: [], errores: ['El archivo no tiene filas.'] };

  const errores: string[] = [];
  const vistos = new Map<string, number>();
  const afiliados: Afiliado[] = [];
  parsed.data.forEach((row, i) => {
    const fila = i + 2;
    const error = (campo: string, mensaje: string) => errores.push(`Fila ${fila} · ${campo}: ${mensaje}`);
    const tipoDoc = (row.tipo_doc ?? '').trim().toUpperCase();
    const numDoc = (row.num_doc ?? '').trim().toUpperCase();
    const fecha = (row.fecha_nacimiento ?? '').trim();
    const antes = errores.length;

    if (!tipoDoc) error('tipo_doc', 'El tipo de documento es obligatorio.');
    if (!numDoc) error('num_doc', 'El documento es obligatorio.');
    else if (vistos.has(`${tipoDoc}:${numDoc}`)) error('num_doc', `Documento repetido en el archivo (fila ${vistos.get(`${tipoDoc}:${numDoc}`)}).`);
    if (fecha && !esFechaValida(fecha)) error('fecha_nacimiento', `Fecha inválida: ${fecha}.`);

    if (numDoc && !vistos.has(`${tipoDoc}:${numDoc}`)) vistos.set(`${tipoDoc}:${numDoc}`, fila);
    if (errores.length === antes) {
      afiliados.push({
        tipoDoc,
        numDoc,
        nombres: row.nombres?.trim() || null,
        fechaNacimiento: fecha || null,
        sexo: row.sexo?.trim().toUpperCase() || null,
        municipio: /^\d{5}$/.test(row.municipio?.trim() ?? '') ? row.municipio.trim() : null,
      });
    }
  });
  return { afiliados, errores };
}

/** "2026-01" → "2025-12". */
export function periodoAnterior(periodo: string): string {
  const [y, m] = periodo.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}
