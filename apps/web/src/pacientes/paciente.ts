import { useQuery } from '@tanstack/react-query';
import type { DISCAPACIDAD, ETNIA, IDENTIDAD_GENERO, RANGO_INGRESO, REGIMEN, SEXO_BIOLOGICO, TIPO_AFILIADO, ZONA } from '@rutavital/shared';
import { api, ApiError } from '../lib/api';

type De<T extends readonly string[]> = T[number];

export interface Paciente {
  id: string;
  tipoDoc: string;
  numDoc: string;
  // Res. 866 de 2021: names in the annex's order.
  primerApellido: string;
  segundoApellido?: string | null;
  primerNombre: string;
  segundoNombre?: string | null;
  fechaNacimiento: string;
  edad: number;
  esMenor: boolean;
  sexoBiologico: De<typeof SEXO_BIOLOGICO>;
  identidadGenero?: De<typeof IDENTIDAD_GENERO> | null;
  regimen: De<typeof REGIMEN>;
  tipoAfiliado?: De<typeof TIPO_AFILIADO> | null;
  rangoIngreso?: De<typeof RANGO_INGRESO> | null;
  eps: { codigo: string; nombre: string } | null;
  etnia?: De<typeof ETNIA>;
  discapacidad?: De<typeof DISCAPACIDAD>;
  municipio: { codigo: string; nombre: string; departamentoNombre: string };
  zona?: De<typeof ZONA>;
  telefono?: string | null;
  email?: string | null;
  direccion?: string | null;
  acompanantes: { id?: string; nombre: string; parentesco: string; telefono: string; documento?: string | null }[];
}

export interface OpcionCatalogo {
  codigo: string;
  nombre: string;
}

export interface Municipio extends OpcionCatalogo {
  departamentoNombre: string;
}

export const SEXO_ETIQUETA: Record<De<typeof SEXO_BIOLOGICO>, string> = { H: 'Hombre', M: 'Mujer', I: 'Indeterminado o intersexual' };

export const IDENTIDAD_ETIQUETA: Record<De<typeof IDENTIDAD_GENERO>, string> = {
  masculino: 'Masculino',
  femenino: 'Femenino',
  transgenero: 'Transgénero',
  no_binario: 'No binario',
  otro: 'Otro',
  no_reporta: 'No reporta',
};

export const REGIMEN_ETIQUETA: Record<De<typeof REGIMEN>, string> = {
  contributivo: 'Contributivo',
  subsidiado: 'Subsidiado',
  especial: 'Especial',
  excepcion: 'Excepción',
  no_asegurado: 'No asegurado',
};

export const TIPO_AFILIADO_ETIQUETA: Record<De<typeof TIPO_AFILIADO>, string> = { cotizante: 'Cotizante', beneficiario: 'Beneficiario' };

export const ETNIA_ETIQUETA: Record<De<typeof ETNIA>, string> = {
  indigena: 'Indígena',
  rrom: 'Rrom (gitano)',
  raizal: 'Raizal',
  palenquero: 'Palenquero',
  afrocolombiano: 'Negro, mulato o afrocolombiano',
  ninguna: 'Ninguna',
};

export const DISCAPACIDAD_ETIQUETA: Record<De<typeof DISCAPACIDAD>, string> = {
  ninguna: 'Ninguna',
  fisica: 'Física',
  auditiva: 'Auditiva',
  visual: 'Visual',
  sordoceguera: 'Sordoceguera',
  intelectual: 'Intelectual',
  psicosocial: 'Psicosocial (mental)',
  multiple: 'Múltiple',
};

export const ZONA_ETIQUETA: Record<De<typeof ZONA>, string> = { U: 'Urbana', R: 'Rural' };

/** "Contributivo · cotizante · rango B": what the cashier needs to compute the cuota. */
export function afiliacion(p: Pick<Paciente, 'regimen' | 'tipoAfiliado' | 'rangoIngreso'>): string {
  return [REGIMEN_ETIQUETA[p.regimen], p.tipoAfiliado, p.rangoIngreso && `rango ${p.rangoIngreso}`].filter(Boolean).join(' · ');
}

export const documentoQuery = (tipoDoc: string, numDoc: string) => new URLSearchParams({ tipoDoc, numDoc }).toString();

export const clavePaciente = (tipoDoc: string, numDoc: string) => ['paciente', tipoDoc, numDoc] as const;

/** Search by document; `null` when no patient has it. */
export function usePacientePorDocumento(tipoDoc: string, numDoc: string) {
  return useQuery({
    queryKey: clavePaciente(tipoDoc, numDoc),
    enabled: Boolean(tipoDoc && numDoc),
    queryFn: async () => {
      try {
        return await api.get<Paciente>(`/pacientes?${documentoQuery(tipoDoc, numDoc)}`);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
  });
}

/**
 * EPS that insure the given regime (SISPRO gives the same EPS a different code per regime).
 * Nothing to list for the uninsured or before a regime is chosen.
 */
export function useEps(regimen: string) {
  return useQuery({
    queryKey: ['catalogo', 'eps', regimen],
    queryFn: () => api.get<OpcionCatalogo[]>(`/catalogos/eps?${new URLSearchParams({ regimen })}`),
    enabled: regimen !== '' && regimen !== 'no_asegurado',
    staleTime: Infinity,
  });
}

/** Small official catalogs for selects; they change only with a new official file. */
export function useCatalogo(tipo: 'tipo-documento' | 'eps') {
  return useQuery({
    queryKey: ['catalogo', tipo],
    queryFn: () => api.get<OpcionCatalogo[]>(`/catalogos/${tipo}`),
    staleTime: Infinity,
  });
}
