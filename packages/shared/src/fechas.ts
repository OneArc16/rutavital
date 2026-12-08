/** Calendar dates travel as "YYYY-MM-DD" strings: no time zone, no off-by-one at midnight. */
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function esFechaValida(fecha: string): boolean {
  const m = ISO_DATE.exec(fecha);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

function partes(fecha: string): [number, number, number] {
  if (!esFechaValida(fecha)) throw new Error(`Invalid date: ${fecha}`);
  const [y, m, d] = fecha.split('-').map(Number);
  return [y, m, d];
}

/** Completed years between two calendar dates (a 29 February birthday turns a year older on 1 March). */
export function edadEnAnios(nacimiento: string, en: string): number {
  const [y1, m1, d1] = partes(nacimiento);
  const [y2, m2, d2] = partes(en);
  const cumplioEsteAnio = m2 > m1 || (m2 === m1 && d2 >= d1);
  return y2 - y1 - (cumplioEsteAnio ? 0 : 1);
}

/** Today's calendar date in Colombia. */
export function hoyEnBogota(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}
