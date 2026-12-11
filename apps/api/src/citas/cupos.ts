import { minutosDelDia, type DiaPlanificado } from '@rutavital/shared';

/** Bogotá has no daylight saving time: local time is always UTC−5. */
const DESFASE_BOGOTA_MIN = 5 * 60;

/** The instant of a Bogotá local time on a calendar day. */
const instante = (dia: string, minutos: number) => new Date(Date.parse(`${dia}T00:00:00Z`) + (minutos + DESFASE_BOGOTA_MIN) * 60_000);

/**
 * Citas S10: the slots an agenda creates for one doctor — each planned date's blocks
 * split into slots of that date's minutes, minus blocks ("bloqueos") and slots that
 * already started. Existing or overlapping slots are skipped by the database on insert.
 */
export function intervalosDePlan(
  plan: Pick<DiaPlanificado, 'fecha' | 'bloques' | 'duracionMinutos'>[],
  bloqueos: { desde: Date; hasta: Date }[],
  ahora: Date,
): { fecha: string; inicio: Date; fin: Date }[] {
  const out: { fecha: string; inicio: Date; fin: Date }[] = [];
  for (const dia of plan) {
    for (const b of dia.bloques) {
      const fin = minutosDelDia(b.horaFin);
      for (let m = minutosDelDia(b.horaInicio); m + dia.duracionMinutos <= fin; m += dia.duracionMinutos) {
        const inicio = instante(dia.fecha, m);
        const termina = instante(dia.fecha, m + dia.duracionMinutos);
        if (inicio <= ahora) continue;
        if (bloqueos.some((x) => x.desde < termina && inicio < x.hasta)) continue;
        out.push({ fecha: dia.fecha, inicio, fin: termina });
      }
    }
  }
  return out.sort((a, b) => a.inicio.getTime() - b.inicio.getTime());
}
