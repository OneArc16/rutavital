/**
 * Official catalogs (S6). Data lives in tables and is loaded from official
 * files; only the file shape and code formats are described here.
 */
export interface ExtraColumn {
  /** Normalized file header (lowercase, no accents, spaces as "_"). */
  header: string;
  /** Prisma field name. */
  field: string;
  pattern?: RegExp;
  required: boolean;
}

export interface CatalogDefinition {
  /** Prisma model delegate name. */
  model: 'catalogoTipoDocumento' | 'catalogoDivipola' | 'catalogoCie10' | 'catalogoCups' | 'catalogoEps' | 'catalogoOcupacion';
  descripcion: string;
  codigo: RegExp;
  extra: ExtraColumn[];
}

export const CATALOGS = {
  'tipo-documento': {
    model: 'catalogoTipoDocumento',
    descripcion: 'Tipos de documento de identificación',
    codigo: /^[A-Z]{2,3}$/,
    extra: [],
  },
  divipola: {
    model: 'catalogoDivipola',
    descripcion: 'Municipios DIVIPOLA (DANE)',
    codigo: /^\d{5}$/,
    extra: [
      { header: 'departamento_codigo', field: 'departamentoCodigo', pattern: /^\d{2}$/, required: true },
      { header: 'departamento_nombre', field: 'departamentoNombre', required: true },
    ],
  },
  cie10: {
    model: 'catalogoCie10',
    descripcion: 'Clasificación Internacional de Enfermedades CIE-10',
    codigo: /^[A-Z]\d{2}[0-9A-Z]{0,2}$/,
    extra: [],
  },
  cups: {
    model: 'catalogoCups',
    descripcion: 'Clasificación Única de Procedimientos en Salud CUPS',
    codigo: /^[0-9A-Z]{6}$/,
    extra: [],
  },
  eps: {
    model: 'catalogoEps',
    descripcion: 'Entidades administradoras de planes de beneficios (EPS)',
    codigo: /^[A-Z0-9]{3,10}$/,
    extra: [
      { header: 'nit', field: 'nit', pattern: /^\d{6,12}(-\d)?$/, required: false },
      { header: 'regimenes', field: 'regimenes', required: false },
    ],
  },
  ocupacion: {
    model: 'catalogoOcupacion',
    descripcion: 'Ocupaciones (CIUO)',
    codigo: /^\d{1,6}$/,
    extra: [],
  },
} as const satisfies Record<string, CatalogDefinition>;

export type CatalogType = keyof typeof CATALOGS;

export function catalogDefinition(tipo: string): CatalogDefinition {
  if (!Object.hasOwn(CATALOGS, tipo)) throw new Error(`Unknown catalog: ${tipo}`);
  return CATALOGS[tipo as CatalogType];
}
