import { minutosDelDia } from '@rutavital/shared';

/** Bogotá has no daylight saving time: local time is always UTC−5. */
const DESFASE_BOGOTA_MIN = 5 * 60;
const DIA_MS = 24 * 60 * 60 * 1000;

export interface BloqueHorario {
  diaSemana: number;
  horaInicio: string;
  horaFin: string;
}

/** Calendar days from `desde` to `hasta` (inclusive), as YYYY-MM-DD. */
function dias(desde: string, hasta: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${desde}T00:00:00Z`); t <= Date.parse(`${hasta}T00:00:00Z`); t += DIA_MS) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

/** ISO weekday of a calendar day: 1 = Monday … 7 = Sunday. */
const diaSemana = (dia: string) => new Date(`${dia}T00:00:00Z`).getUTCDay() || 7;

/** The instant of a Bogotá local time on a calendar day. */
const instante = (dia: string, minutos: number) => new Date(Date.parse(`${dia}T00:00:00Z`) + (minutos + DESFASE_BOGOTA_MIN) * 60_000);

/**
 * Citas S8: the slots "Generar agenda" creates for one professional — each block of
 * the work schedule split into slots of the chosen length, minus blocks ("bloqueos")
 * and slots that already started. Existing or overlapping slots are skipped by the
 * database on insert.
 */
export function generarIntervalos(p: {
  bloques: BloqueHorario[];
  duracionMinutos: number;
  desde: string;
  hasta: string;
  bloqueos: { desde: Date; hasta: Date }[];
  ahora: Date;
}): { inicio: Date; fin: Date }[] {
  const out: { inicio: Date; fin: Date }[] = [];
  for (const dia of dias(p.desde, p.hasta)) {
    const semana = diaSemana(dia);
    for (const b of p.bloques) {
      if (b.diaSemana !== semana) continue;
      const fin = minutosDelDia(b.horaFin);
      for (let m = minutosDelDia(b.horaInicio); m + p.duracionMinutos <= fin; m += p.duracionMinutos) {
        const inicio = instante(dia, m);
        const termina = instante(dia, m + p.duracionMinutos);
        if (inicio <= p.ahora) continue;
        if (p.bloqueos.some((x) => x.desde < termina && inicio < x.hasta)) continue;
        out.push({ inicio, fin: termina });
      }
    }
  }
  return out.sort((a, b) => a.inicio.getTime() - b.inicio.getTime());
}
