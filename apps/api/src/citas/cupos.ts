import { minutosDelDia } from '@rutavital/shared';

/** Bogotá has no daylight saving time: local time is always UTC−5. */
const DESFASE_BOGOTA_MIN = 5 * 60;
const DIA_MS = 24 * 60 * 60 * 1000;

export interface HorarioCupos {
  diaSemana: number;
  horaInicio: string;
  horaFin: string;
  duracionMinutos: number;
  vigenteDesde: string;
  vigenteHasta: string | null;
}

export interface Cupo {
  inicio: Date;
  fin: Date;
  libre: boolean;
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
 * Citas S3: slots of a professional between two days, from the schedules in force,
 * minus blocks, marking those with an active appointment; only slots that have
 * not started yet. Slots are computed, never stored.
 */
export function generarCupos(p: {
  horarios: HorarioCupos[];
  bloqueos: { desde: Date; hasta: Date }[];
  /** Active appointments of the professional: a slot is taken if it overlaps any of them. */
  ocupados: { inicio: Date; fin: Date }[];
  desde: string;
  hasta: string;
  ahora: Date;
}): Cupo[] {
  const cupos: Cupo[] = [];
  for (const dia of dias(p.desde, p.hasta)) {
    const semana = diaSemana(dia);
    for (const h of p.horarios) {
      if (h.diaSemana !== semana || dia < h.vigenteDesde || (h.vigenteHasta && dia > h.vigenteHasta)) continue;
      const fin = minutosDelDia(h.horaFin);
      for (let m = minutosDelDia(h.horaInicio); m + h.duracionMinutos <= fin; m += h.duracionMinutos) {
        const inicio = instante(dia, m);
        const termina = instante(dia, m + h.duracionMinutos);
        if (inicio <= p.ahora) continue;
        if (p.bloqueos.some((b) => b.desde < termina && inicio < b.hasta)) continue;
        cupos.push({ inicio, fin: termina, libre: !p.ocupados.some((o) => o.inicio < termina && inicio < o.fin) });
      }
    }
  }
  return cupos.sort((a, b) => a.inicio.getTime() - b.inicio.getTime());
}
