import { crearPacienteSchema, type CrearPaciente } from '@rutavital/shared';
import { columnaDeCampo } from './columnas.js';
import type { FilaArchivo } from './lector.js';

export interface ErrorFila {
  fila: number;
  campo: string;
  mensaje: string;
}

export interface Catalogos {
  tiposDoc: Set<string>;
  municipios: Set<string>;
  eps: Set<string>;
}

const SI = new Set(['SI', 'SÍ', 'S', 'X', 'TRUE', '1']);

const opcional = (v: string | undefined) => (v && v.trim() !== '' ? v.trim() : undefined);

/** One file row → the same input the one-by-one registration validates. */
export function aEntrada(v: Record<string, string>) {
  const acompanante = opcional(v.acompanante_nombre)
    ? [
        {
          nombre: v.acompanante_nombre,
          parentesco: v.acompanante_parentesco ?? '',
          telefono: v.acompanante_telefono ?? '',
          documento: opcional(v.acompanante_documento),
        },
      ]
    : [];
  return {
    tipoDoc: v.tipo_doc ?? '',
    numDoc: v.num_doc ?? '',
    primerApellido: v.primer_apellido ?? '',
    segundoApellido: opcional(v.segundo_apellido),
    primerNombre: v.primer_nombre ?? '',
    segundoNombre: opcional(v.segundo_nombre),
    fechaNacimiento: v.fecha_nacimiento ?? '',
    sexoBiologico: opcional(v.sexo_biologico?.toUpperCase()),
    identidadGenero: opcional(v.identidad_genero?.toLowerCase()),
    regimen: opcional(v.regimen?.toLowerCase()),
    tipoAfiliado: opcional(v.tipo_afiliado?.toLowerCase()),
    rangoIngreso: opcional(v.rango_ingreso?.toUpperCase()),
    epsCodigo: opcional(v.eps_codigo),
    etnia: opcional(v.etnia?.toLowerCase()),
    discapacidad: opcional(v.discapacidad?.toLowerCase()),
    municipioDivipola: v.municipio ?? '',
    zona: opcional(v.zona?.toUpperCase()),
    telefono: opcional(v.telefono),
    email: opcional(v.email),
    direccion: opcional(v.direccion),
    autorizaTratamientoDatos: SI.has((v.autoriza_datos ?? '').trim().toUpperCase()),
    acompanantes: acompanante,
  };
}

/** Zod's generic English messages become short Spanish ones; our own (Spanish) messages are kept. */
function mensaje(issue: { code: string; message: string }): string {
  if (!/^(Invalid|Too (small|big)|Expected|Required)/.test(issue.message)) return issue.message;
  return issue.code === 'invalid_type' ? 'El valor es obligatorio.' : 'Valor inválido.';
}

/**
 * Validates every row with the same rules as one-by-one registration (shared
 * schema), plus official catalogs and duplicates inside the file.
 */
export function validarFilas(filas: FilaArchivo[], catalogos: Catalogos) {
  const errores: ErrorFila[] = [];
  const validas: { fila: number; datos: CrearPaciente }[] = [];
  const primeraFila = new Map<string, number>();

  for (const { fila, valores } of filas) {
    const propios: ErrorFila[] = [];
    const r = crearPacienteSchema.safeParse(aEntrada(valores));
    if (!r.success) {
      const vistos = new Set<string>();
      for (const issue of r.error.issues) {
        const campo = columnaDeCampo(issue.path.join('.'));
        if (vistos.has(campo)) continue;
        vistos.add(campo);
        propios.push({ fila, campo, mensaje: mensaje(issue as never) });
      }
    } else {
      const d = r.data;
      if (!catalogos.tiposDoc.has(d.tipoDoc)) propios.push({ fila, campo: 'tipo_doc', mensaje: 'El tipo de documento no existe o no está vigente.' });
      if (!catalogos.municipios.has(d.municipioDivipola)) {
        propios.push({ fila, campo: 'municipio', mensaje: 'El municipio no existe en DIVIPOLA o no está vigente.' });
      }
      if (d.epsCodigo && !catalogos.eps.has(d.epsCodigo)) propios.push({ fila, campo: 'eps_codigo', mensaje: 'La EPS no existe o no está vigente.' });
      const clave = `${d.tipoDoc}:${d.numDoc}`;
      if (primeraFila.has(clave)) {
        propios.push({ fila, campo: 'num_doc', mensaje: `Documento repetido en el archivo (fila ${primeraFila.get(clave)}).` });
      } else {
        primeraFila.set(clave, fila);
      }
      if (propios.length === 0) validas.push({ fila, datos: d });
    }
    errores.push(...propios);
  }
  return { validas, errores };
}
