import { z } from 'zod';
import { edadEnAnios, esFechaValida, hoyEnBogota } from './fechas.js';

/** Fixed vocabularies from the norms (RIPS / Res. 866). Official catalogs live in database tables. */
export const SEXO_BIOLOGICO = ['H', 'M', 'I'] as const;
export const IDENTIDAD_GENERO = ['masculino', 'femenino', 'transgenero', 'no_binario', 'otro', 'no_reporta'] as const;
export const REGIMEN = ['contributivo', 'subsidiado', 'especial', 'excepcion', 'no_asegurado'] as const;
export const ETNIA = ['indigena', 'rrom', 'raizal', 'palenquero', 'afrocolombiano', 'ninguna'] as const;
export const DISCAPACIDAD = [
  'ninguna',
  'fisica',
  'auditiva',
  'visual',
  'sordoceguera',
  'intelectual',
  'psicosocial',
  'multiple',
] as const;
export const ZONA = ['U', 'R'] as const;
/** Needed to compute the cuota moderadora in the contributory regime. */
export const TIPO_AFILIADO = ['cotizante', 'beneficiario'] as const;
export const RANGO_INGRESO = ['A', 'B', 'C'] as const;

export const MAYORIA_DE_EDAD = 18;

export const MENSAJES_PACIENTE = {
  fechaInvalida: 'Fecha inválida (use AAAA-MM-DD).',
  fechaFutura: 'La fecha de nacimiento no puede ser futura.',
  epsObligatoria: 'La EPS es obligatoria salvo para pacientes no asegurados.',
  acompananteObligatorio: 'Los menores de 18 años requieren acompañante.',
  autorizacionObligatoria: 'Debe registrar la autorización de tratamiento de datos personales.',
  longitudNombre: 'Debe tener entre 2 y 60 caracteres.',
} as const;

const texto = (max: number) => z.string().trim().min(1).max(max);

/** Res. 866 de 2021, Anexo Técnico, "Nombres y apellidos": alphanumeric, 2 to 60 characters each. */
const parteDelNombre = z.string().trim().min(2, MENSAJES_PACIENTE.longitudNombre).max(60, MENSAJES_PACIENTE.longitudNombre);

const fechaNacimiento = z
  .string()
  .refine(esFechaValida, MENSAJES_PACIENTE.fechaInvalida)
  .refine((f) => !esFechaValida(f) || f <= hoyEnBogota(), MENSAJES_PACIENTE.fechaFutura)
  .refine((f) => !esFechaValida(f) || f >= '1900-01-01', MENSAJES_PACIENTE.fechaInvalida);

export const acompananteSchema = z.object({
  nombre: texto(150),
  parentesco: texto(50),
  documento: z.string().trim().max(30).optional(),
  telefono: z.string().trim().regex(/^[0-9+ ]{7,15}$/),
});

/** Administrative fields; shared by creation and edition. */
const pacienteBase = z.object({
  tipoDoc: z.string().trim().toUpperCase().regex(/^[A-Z]{2,3}$/),
  numDoc: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{3,20}$/),
  // Order of the Res. 866 annex: primer apellido, segundo apellido, primer nombre, segundo nombre.
  primerApellido: parteDelNombre,
  segundoApellido: parteDelNombre.optional(),
  primerNombre: parteDelNombre,
  segundoNombre: parteDelNombre.optional(),
  fechaNacimiento,
  sexoBiologico: z.enum(SEXO_BIOLOGICO),
  identidadGenero: z.enum(IDENTIDAD_GENERO).optional(),
  regimen: z.enum(REGIMEN),
  tipoAfiliado: z.enum(TIPO_AFILIADO).optional(),
  rangoIngreso: z.enum(RANGO_INGRESO).optional(),
  epsCodigo: z.string().trim().toUpperCase().min(1).optional(),
  etnia: z.enum(ETNIA),
  discapacidad: z.enum(DISCAPACIDAD),
  municipioDivipola: z.string().regex(/^\d{5}$/),
  zona: z.enum(ZONA),
  telefono: z.string().trim().regex(/^[0-9+ ]{7,15}$/).optional(),
  email: z.email().optional(),
  direccion: z.string().trim().max(200).optional(),
});

export interface NombresPaciente {
  primerApellido: string;
  segundoApellido?: string | null;
  primerNombre: string;
  segundoNombre?: string | null;
}

/** Full name in reading order ("Ana María Pérez Gómez"); missing parts are skipped. */
export function nombreCompleto(p: NombresPaciente): string {
  return [p.primerNombre, p.segundoNombre, p.primerApellido, p.segundoApellido].filter(Boolean).join(' ');
}

export function esMenorDeEdad(fechaNacimiento: string, en: string = hoyEnBogota()): boolean {
  return edadEnAnios(fechaNacimiento, en) < MAYORIA_DE_EDAD;
}

export interface ReglaIncumplida {
  campo: 'epsCodigo' | 'acompanantes';
  mensaje: string;
}

/**
 * Rules that depend on the patient's whole state, so they are checked on the
 * final record: at registration and again after every correction.
 */
export function reglasPaciente(
  p: { regimen: string; epsCodigo?: string | null; fechaNacimiento: string },
  acompanantesActivos: number,
): ReglaIncumplida[] {
  const fallas: ReglaIncumplida[] = [];
  if (p.regimen !== 'no_asegurado' && !p.epsCodigo) {
    fallas.push({ campo: 'epsCodigo', mensaje: MENSAJES_PACIENTE.epsObligatoria });
  }
  if (esFechaValida(p.fechaNacimiento) && esMenorDeEdad(p.fechaNacimiento) && acompanantesActivos === 0) {
    fallas.push({ campo: 'acompanantes', mensaje: MENSAJES_PACIENTE.acompananteObligatorio });
  }
  return fallas;
}

export const crearPacienteSchema = pacienteBase
  .extend({
    autorizaTratamientoDatos: z.literal(true, { error: MENSAJES_PACIENTE.autorizacionObligatoria }),
    acompanantes: z.array(acompananteSchema).max(5).default([]),
  })
  .superRefine((p, ctx) => {
    for (const falla of reglasPaciente(p, p.acompanantes.length)) {
      ctx.addIssue({ code: 'custom', path: [falla.campo], message: falla.mensaje });
    }
  });

/**
 * Admissions update contact, EPS and regime; any administrative field may be
 * corrected, and optional ones cleared with null. The API re-checks
 * `reglasPaciente` on the resulting record.
 */
export const actualizarPacienteSchema = pacienteBase
  .extend({
    segundoApellido: pacienteBase.shape.segundoApellido.nullable(),
    segundoNombre: pacienteBase.shape.segundoNombre.nullable(),
    epsCodigo: pacienteBase.shape.epsCodigo.nullable(),
    tipoAfiliado: pacienteBase.shape.tipoAfiliado.nullable(),
    rangoIngreso: pacienteBase.shape.rangoIngreso.nullable(),
    identidadGenero: pacienteBase.shape.identidadGenero.nullable(),
    telefono: pacienteBase.shape.telefono.nullable(),
    email: pacienteBase.shape.email.nullable(),
    direccion: pacienteBase.shape.direccion.nullable(),
  })
  .partial()
  .refine((p) => Object.keys(p).length > 0, 'No hay cambios.');

export type CrearPaciente = z.infer<typeof crearPacienteSchema>;
export type ActualizarPaciente = z.infer<typeof actualizarPacienteSchema>;
export type Acompanante = z.infer<typeof acompananteSchema>;
