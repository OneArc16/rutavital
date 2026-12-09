import { BadRequestException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import { normalizeHeader } from '../catalogs/catalog-file.js';

export interface FilaArchivo {
  /** Line number in the file (1 = header). */
  fila: number;
  valores: Record<string, string>;
}

export const MENSAJE_FORMATO = 'Use un archivo .xlsx o .csv.';

/** Excel cell → text. Dates become AAAA-MM-DD (ExcelJS dates are UTC). */
function texto(valor: ExcelJS.CellValue): string {
  if (valor === null || valor === undefined) return '';
  if (valor instanceof Date) return valor.toISOString().slice(0, 10);
  if (typeof valor === 'object') {
    if ('richText' in valor) return valor.richText.map((r) => r.text).join('');
    if ('text' in valor) return String(valor.text);
    if ('result' in valor) return texto(valor.result as ExcelJS.CellValue);
    return '';
  }
  return String(valor).trim();
}

async function leerXlsx(buffer: Buffer): Promise<FilaArchivo[]> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw new BadRequestException(MENSAJE_FORMATO);
  }
  const hoja = wb.worksheets[0];
  if (!hoja) return [];
  const encabezados = (hoja.getRow(1).values as ExcelJS.CellValue[]).map((v) => normalizeHeader(texto(v)));
  const filas: FilaArchivo[] = [];
  hoja.eachRow((row, numero) => {
    if (numero === 1) return;
    const valores: Record<string, string> = {};
    (row.values as ExcelJS.CellValue[]).forEach((v, i) => {
      if (encabezados[i]) valores[encabezados[i]] = texto(v);
    });
    if (Object.values(valores).some((v) => v !== '')) filas.push({ fila: numero, valores });
  });
  return filas;
}

function leerCsv(buffer: Buffer): FilaArchivo[] {
  const parsed = Papa.parse<Record<string, string>>(buffer.toString('utf8').replace(/^﻿/, ''), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: normalizeHeader,
  });
  return parsed.data.map((valores, i) => ({
    fila: i + 2,
    valores: Object.fromEntries(Object.entries(valores).map(([k, v]) => [k, (v ?? '').trim()])),
  }));
}

/** Reads the first sheet of an .xlsx file or a CSV ("," or ";"). */
export async function leerArchivo(buffer: Buffer, nombre: string): Promise<FilaArchivo[]> {
  const extension = nombre.toLowerCase().split('.').pop();
  if (extension === 'xlsx') return leerXlsx(buffer);
  if (extension === 'csv') return leerCsv(buffer);
  throw new BadRequestException(MENSAJE_FORMATO);
}
