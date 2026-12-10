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
