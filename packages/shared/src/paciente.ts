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

export const MAYORIA_DE_EDAD = 18;

export const MENSAJES_PACIENTE = {
  fechaInvalida: 'Fecha inválida (use AAAA-MM-DD).',
  fechaFutura: 'La fecha de nacimiento no puede ser futura.',
  epsObligatoria: 'La EPS es obligatoria salvo para pacientes no asegurados.',
  acompananteObligatorio: 'Los menores de 18 años requieren acompañante.',
  autorizacionObligatoria: 'Debe registrar la autorización de tratamiento de datos personales.',
} as const;

const texto = (max: number) => z.string().trim().min(1).max(max);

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
  nombres: texto(100),
  apellidos: texto(100),
  fechaNacimiento,
  sexoBiologico: z.enum(SEXO_BIOLOGICO),
  identidadGenero: z.enum(IDENTIDAD_GENERO).optional(),
  regimen: z.enum(REGIMEN),
  epsCodigo: z.string().trim().toUpperCase().min(1).optional(),
  etnia: z.enum(ETNIA),
  discapacidad: z.enum(DISCAPACIDAD),
  municipioDivipola: z.string().regex(/^\d{5}$/),
  zona: z.enum(ZONA),
  telefono: z.string().trim().regex(/^[0-9+ ]{7,15}$/).optional(),
  email: z.email().optional(),
  direccion: z.string().trim().max(200).optional(),
});

function reglasEps(p: { regimen?: string; epsCodigo?: string }, ctx: z.RefinementCtx) {
  if (p.regimen && p.regimen !== 'no_asegurado' && !p.epsCodigo) {
    ctx.addIssue({ code: 'custom', path: ['epsCodigo'], message: MENSAJES_PACIENTE.epsObligatoria });
  }
}

export function esMenorDeEdad(fechaNacimiento: string, en: string = hoyEnBogota()): boolean {
  return edadEnAnios(fechaNacimiento, en) < MAYORIA_DE_EDAD;
}

export const crearPacienteSchema = pacienteBase
  .extend({
    autorizaTratamientoDatos: z.literal(true, { error: MENSAJES_PACIENTE.autorizacionObligatoria }),
    acompanantes: z.array(acompananteSchema).max(5).default([]),
  })
  .superRefine((p, ctx) => {
    reglasEps(p, ctx);
    if (esFechaValida(p.fechaNacimiento) && esMenorDeEdad(p.fechaNacimiento) && p.acompanantes.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['acompanantes'], message: MENSAJES_PACIENTE.acompananteObligatorio });
    }
  });

/** Admissions update contact, EPS and regime; any administrative field may be corrected. */
export const actualizarPacienteSchema = pacienteBase.partial().superRefine(reglasEps);

export type CrearPaciente = z.infer<typeof crearPacienteSchema>;
export type ActualizarPaciente = z.infer<typeof actualizarPacienteSchema>;
export type Acompanante = z.infer<typeof acompananteSchema>;
