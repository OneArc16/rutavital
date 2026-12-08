import { edadEnAnios } from './fechas.js';

export const CURSOS_VIDA = ['primera_infancia', 'infancia', 'adolescencia', 'juventud', 'adultez', 'vejez'] as const;
export type CursoVida = (typeof CURSOS_VIDA)[number];

export const TIPOS_ATENCION = ['consulta_externa', 'ruta_pym', 'materno_perinatal'] as const;
export type TipoAtencion = (typeof TIPOS_ATENCION)[number];

export const ESTADOS_ADMISION = ['registrada', 'activada', 'en_atencion', 'cerrada', 'anulada', 'no_asistio'] as const;
export type EstadoAdmision = (typeof ESTADOS_ADMISION)[number];

/** Res. 3280 life courses; each range runs to 11 months and 29 days of its last year. */
const LIMITES: [edadMinima: number, curso: CursoVida][] = [
  [60, 'vejez'],
  [29, 'adultez'],
  [18, 'juventud'],
  [12, 'adolescencia'],
  [6, 'infancia'],
  [0, 'primera_infancia'],
];

/** Golden rule of the plan: the life course is computed from the birth date and the attention date. */
export function cursoDeVida(fechaNacimiento: string, fechaAtencion: string): CursoVida {
  if (fechaAtencion < fechaNacimiento) throw new Error('La fecha de atención es anterior al nacimiento.');
  const edad = edadEnAnios(fechaNacimiento, fechaAtencion);
  return LIMITES.find(([minima]) => edad >= minima)![1];
}

/**
 * Admissions move in one direction only; cancelling or a no-show is possible
 * only before the professional opens the attention (plan, "Módulos funcionales").
 * The database enforces the same table with a trigger.
 */
export const TRANSICIONES_ADMISION: Record<EstadoAdmision, readonly EstadoAdmision[]> = {
  registrada: ['activada', 'anulada'],
  activada: ['en_atencion', 'anulada', 'no_asistio'],
  en_atencion: ['cerrada'],
  cerrada: [],
  anulada: [],
  no_asistio: [],
};

export function puedeTransitar(de: EstadoAdmision, a: EstadoAdmision): boolean {
  return TRANSICIONES_ADMISION[de].includes(a);
}
