import { z } from 'zod';
import { esFechaValida } from './fechas.js';

export const MENSAJES_CITA = {
  horaInvalida: 'Hora inválida (use HH:MM).',
  fechaInvalida: 'Fecha inválida (use AAAA-MM-DD).',
  horaFinal: 'La hora final debe ser posterior a la inicial.',
  sinCupo: 'El horario debe alcanzar al menos para un cupo.',
  vigencia: 'La vigencia termina antes de empezar.',
  bloqueoRango: 'El bloqueo debe terminar después de empezar.',
  rangoInvertido: 'La fecha final es anterior a la inicial.',
  rangoLargo: 'Consulte como máximo 31 días.',
  bloquesSolapados: 'Los bloques del mismo día no pueden cruzarse.',
  sinBloques: 'Agregue al menos un bloque de atención.',
  generacionLarga: 'Genere como máximo 90 días a la vez.',
  duracion: 'Use múltiplos de 5, entre 5 y 240 minutos.',
  sinMedicos: 'Agregue al menos un médico.',
} as const;

const HORA = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const hora = z.string().regex(HORA, MENSAJES_CITA.horaInvalida);
const fecha = z.string().refine(esFechaValida, MENSAJES_CITA.fechaInvalida);

/** "08:30" → 510 minutes since midnight. */
export function minutosDelDia(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** Citas S2: a weekly schedule of a professional, in Bogotá local time. */
export const horarioSchema = z
  .object({
    /** ISO weekday: 1 = Monday … 7 = Sunday. */
    diaSemana: z.number().int().min(1).max(7),
    horaInicio: hora,
    horaFin: hora,
    duracionMinutos: z.number().int().min(5).max(120),
    vigenteDesde: fecha,
    vigenteHasta: fecha.optional(),
  })
  .superRefine((h, ctx) => {
    if (!HORA.test(h.horaInicio) || !HORA.test(h.horaFin)) return;
    const largo = minutosDelDia(h.horaFin) - minutosDelDia(h.horaInicio);
    if (largo <= 0) ctx.addIssue({ code: 'custom', path: ['horaFin'], message: MENSAJES_CITA.horaFinal });
    else if (largo < h.duracionMinutos) ctx.addIssue({ code: 'custom', path: ['horaFin'], message: MENSAJES_CITA.sinCupo });
    if (h.vigenteHasta && esFechaValida(h.vigenteHasta) && esFechaValida(h.vigenteDesde) && h.vigenteHasta < h.vigenteDesde) {
      ctx.addIssue({ code: 'custom', path: ['vigenteHasta'], message: MENSAJES_CITA.vigencia });
    }
  });

/** Citas S7: a time block of a weekday in a work schedule. */
export const bloqueHorarioSchema = z
  .object({
    /** ISO weekday: 1 = Monday … 7 = Sunday. */
    diaSemana: z.number().int().min(1).max(7),
    horaInicio: hora,
    horaFin: hora,
  })
  .refine((b) => !HORA.test(b.horaInicio) || !HORA.test(b.horaFin) || b.horaFin > b.horaInicio, { path: ['horaFin'], message: MENSAJES_CITA.horaFinal });

/** Blocks of the same weekday must not overlap. */
function sinSolapes(h: { bloques: { diaSemana: number; horaInicio: string; horaFin: string }[] }, ctx: z.RefinementCtx) {
  h.bloques.forEach((b, i) => {
    const cruza = h.bloques.some((o, j) => j !== i && o.diaSemana === b.diaSemana && o.horaInicio < b.horaFin && b.horaInicio < o.horaFin);
    if (cruza) ctx.addIssue({ code: 'custom', path: ['bloques', i, 'horaInicio'], message: MENSAJES_CITA.bloquesSolapados });
  });
}

const horarioLaboralBase = z.object({
  nombre: z.string().trim().min(3).max(100),
  bloques: z.array(bloqueHorarioSchema).min(1, MENSAJES_CITA.sinBloques).max(70),
});

/** Citas S7: a sede work schedule (sede-wide when profesionalId is absent) with its weekday blocks. */
export const horarioLaboralSchema = horarioLaboralBase.extend({ profesionalId: z.uuid().optional() }).superRefine(sinSolapes);

/** Editing keeps the scope; only the name and the blocks change. */
export const editarHorarioLaboralSchema = horarioLaboralBase.superRefine(sinSolapes);

const MAX_DIAS_GENERACION = 90;

/** Citas S10: how an agenda is attended. */
export const MODALIDADES_AGENDA = ['presencial', 'teleconsulta'] as const;
export type ModalidadAgenda = (typeof MODALIDADES_AGENDA)[number];

/** Minutes per consultation: multiples of 5, from 5 to 240. */
export const duracionConsultaSchema = z
  .number({ error: MENSAJES_CITA.duracion })
  .int(MENSAJES_CITA.duracion)
  .min(5, MENSAJES_CITA.duracion)
  .max(240, MENSAJES_CITA.duracion)
  .multipleOf(5, MENSAJES_CITA.duracion);

/** A date of this agenda with its own blocks and minutes (the work schedule is not changed). */
const diaPersonalizadoSchema = z.object({
  fecha,
  bloques: z.array(z.object({ horaInicio: hora, horaFin: hora })).min(1, MENSAJES_CITA.sinBloques).max(12),
  duracionMinutos: duracionConsultaSchema.optional(),
});

/** A doctor in this agenda: own minutes, excluded dates and customized dates. */
const medicoAgendaSchema = z.object({
  profesionalId: z.uuid(),
  duracionMinutos: duracionConsultaSchema.optional(),
  fechasExcluidas: z.array(fecha).max(100).default([]),
  dias: z.array(diaPersonalizadoSchema).max(100).default([]),
});

/** Citas S10, S12: "Calcular agenda" / create an agenda for doctors, dates and minutes. */
export const generarAgendaSchema = z
  .object({
    modalidad: z.enum(MODALIDADES_AGENDA),
    desde: fecha,
    hasta: fecha,
    duracionMinutos: duracionConsultaSchema,
    /** Dates without slots for everyone (holidays and days without schedule are suggested by the screen). */
    fechasExcluidas: z.array(fecha).max(100).default([]),
    medicos: z.array(medicoAgendaSchema).min(1, MENSAJES_CITA.sinMedicos).max(200),
  })
  .refine((g) => g.hasta >= g.desde, { path: ['hasta'], message: MENSAJES_CITA.rangoInvertido })
  .refine((g) => (Date.parse(g.hasta) - Date.parse(g.desde)) / 86_400_000 < MAX_DIAS_GENERACION, { path: ['hasta'], message: MENSAJES_CITA.generacionLarga });

export type GenerarAgenda = z.infer<typeof generarAgendaSchema>;
export type MedicoAgenda = z.infer<typeof medicoAgendaSchema>;

export type HorarioLaboral = z.infer<typeof horarioLaboralSchema>;

/** Citas S2: the professional does not attend between two instants. */
export const bloqueoSchema = z
  .object({
    desde: z.iso.datetime({ offset: true }),
    hasta: z.iso.datetime({ offset: true }),
    motivo: z.string().trim().min(3).max(200),
  })
  .refine((b) => new Date(b.hasta) > new Date(b.desde), { path: ['hasta'], message: MENSAJES_CITA.bloqueoRango });

export type Horario = z.infer<typeof horarioSchema>;
export type Bloqueo = z.infer<typeof bloqueoSchema>;
