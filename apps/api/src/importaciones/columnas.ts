import {
  DISCAPACIDAD,
  ETNIA,
  IDENTIDAD_GENERO,
  RANGO_INGRESO,
  REGIMEN,
  SEXO_BIOLOGICO,
  TIPO_AFILIADO,
  ZONA,
} from '@rutavital/shared';

export interface ColumnaImportacion {
  /** Header in the file (lowercase, no accents). */
  columna: string;
  /** Field of crearPacienteSchema it feeds, for mapping validation errors back. */
  campo: string;
  obligatoria: boolean;
  ayuda: string;
}

/** Columns of the patient import template, in order. */
export const COLUMNAS_PACIENTE: ColumnaImportacion[] = [
  { columna: 'tipo_doc', campo: 'tipoDoc', obligatoria: true, ayuda: 'Código del catálogo de tipos de documento (CC, TI, RC…)' },
  { columna: 'num_doc', campo: 'numDoc', obligatoria: true, ayuda: 'Número de documento, sin puntos' },
  // Res. 866 de 2021: names in the annex's order, 2 to 60 characters each.
  { columna: 'primer_apellido', campo: 'primerApellido', obligatoria: true, ayuda: 'Primer apellido (2 a 60 caracteres)' },
  { columna: 'segundo_apellido', campo: 'segundoApellido', obligatoria: false, ayuda: 'Segundo apellido, si lo tiene' },
  { columna: 'primer_nombre', campo: 'primerNombre', obligatoria: true, ayuda: 'Primer nombre (2 a 60 caracteres)' },
  { columna: 'segundo_nombre', campo: 'segundoNombre', obligatoria: false, ayuda: 'Segundo nombre, si lo tiene' },
  { columna: 'fecha_nacimiento', campo: 'fechaNacimiento', obligatoria: true, ayuda: 'Fecha (celda de fecha o AAAA-MM-DD)' },
  { columna: 'sexo_biologico', campo: 'sexoBiologico', obligatoria: true, ayuda: SEXO_BIOLOGICO.join(', ') },
  { columna: 'identidad_genero', campo: 'identidadGenero', obligatoria: false, ayuda: IDENTIDAD_GENERO.join(', ') },
  { columna: 'regimen', campo: 'regimen', obligatoria: true, ayuda: REGIMEN.join(', ') },
  { columna: 'tipo_afiliado', campo: 'tipoAfiliado', obligatoria: false, ayuda: `${TIPO_AFILIADO.join(', ')} (contributivo)` },
  { columna: 'rango_ingreso', campo: 'rangoIngreso', obligatoria: false, ayuda: `${RANGO_INGRESO.join(', ')} (contributivo)` },
  { columna: 'eps_codigo', campo: 'epsCodigo', obligatoria: false, ayuda: 'Código del catálogo de EPS; obligatorio salvo no_asegurado' },
  { columna: 'etnia', campo: 'etnia', obligatoria: true, ayuda: ETNIA.join(', ') },
  { columna: 'discapacidad', campo: 'discapacidad', obligatoria: true, ayuda: DISCAPACIDAD.join(', ') },
  { columna: 'municipio', campo: 'municipioDivipola', obligatoria: true, ayuda: 'Código DIVIPOLA de 5 dígitos' },
  { columna: 'zona', campo: 'zona', obligatoria: true, ayuda: `${ZONA.join(', ')} (urbana, rural)` },
  { columna: 'telefono', campo: 'telefono', obligatoria: false, ayuda: 'Teléfono de contacto' },
  { columna: 'email', campo: 'email', obligatoria: false, ayuda: 'Correo electrónico' },
  { columna: 'direccion', campo: 'direccion', obligatoria: false, ayuda: 'Dirección' },
  { columna: 'autoriza_datos', campo: 'autorizaTratamientoDatos', obligatoria: true, ayuda: 'SI: autorizó el tratamiento de datos (Ley 1581)' },
  { columna: 'acompanante_nombre', campo: 'acompanantes', obligatoria: false, ayuda: 'Obligatorio para menores de 18 años' },
  { columna: 'acompanante_parentesco', campo: 'acompanantes.0.parentesco', obligatoria: false, ayuda: 'Parentesco del acompañante' },
  { columna: 'acompanante_telefono', campo: 'acompanantes.0.telefono', obligatoria: false, ayuda: 'Teléfono del acompañante' },
  { columna: 'acompanante_documento', campo: 'acompanantes.0.documento', obligatoria: false, ayuda: 'Documento del acompañante' },
];

/** Schema field path (e.g. "acompanantes.0.nombre") → file column. */
export function columnaDeCampo(path: string): string {
  if (path === 'acompanantes' || path.startsWith('acompanantes.0.nombre')) return 'acompanante_nombre';
  return COLUMNAS_PACIENTE.find((c) => c.campo === path)?.columna ?? path;
}
