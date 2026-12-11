/**
 * Colombian public holidays (Ley 51 de 1983): some fall on their date, some move to
 * the next Monday ("Ley Emiliani") and some depend on Easter. Dates are YYYY-MM-DD.
 */
export interface Festivo {
  fecha: string;
  nombre: string;
}

const DIA_MS = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const fecha = (anio: number, mes: number, dia: number) => Date.UTC(anio, mes - 1, dia);

/** Easter Sunday (Gregorian, anonymous algorithm). */
function pascua(anio: number): number {
  const a = anio % 19;
  const b = Math.floor(anio / 100);
  const c = anio % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return fecha(anio, mes, dia);
}

/** The same day if it is a Monday, otherwise the next Monday. */
function alLunes(t: number): number {
  const semana = new Date(t).getUTCDay();
  return t + ((8 - semana) % 7) * DIA_MS;
}

const memo = new Map<number, Festivo[]>();

export function festivosDe(anio: number): Festivo[] {
  const guardado = memo.get(anio);
  if (guardado) return guardado;
  const p = pascua(anio);
  const lista: [number, string][] = [
    [fecha(anio, 1, 1), 'Año Nuevo'],
    [alLunes(fecha(anio, 1, 6)), 'Reyes Magos'],
    [alLunes(fecha(anio, 3, 19)), 'San José'],
    [p - 3 * DIA_MS, 'Jueves Santo'],
    [p - 2 * DIA_MS, 'Viernes Santo'],
    [fecha(anio, 5, 1), 'Día del Trabajo'],
    [alLunes(p + 39 * DIA_MS), 'Ascensión del Señor'],
    [alLunes(p + 60 * DIA_MS), 'Corpus Christi'],
    [alLunes(p + 68 * DIA_MS), 'Sagrado Corazón'],
    [alLunes(fecha(anio, 6, 29)), 'San Pedro y San Pablo'],
    [fecha(anio, 7, 20), 'Día de la Independencia'],
    [fecha(anio, 8, 7), 'Batalla de Boyacá'],
    [alLunes(fecha(anio, 8, 15)), 'Asunción de la Virgen'],
    [alLunes(fecha(anio, 10, 12)), 'Día de la Raza'],
    [alLunes(fecha(anio, 11, 1)), 'Todos los Santos'],
    [alLunes(fecha(anio, 11, 11)), 'Independencia de Cartagena'],
    [fecha(anio, 12, 8), 'Inmaculada Concepción'],
    [fecha(anio, 12, 25), 'Navidad'],
  ];
  const festivos = lista.map(([t, nombre]) => ({ fecha: iso(t), nombre })).sort((x, y) => x.fecha.localeCompare(y.fecha));
  memo.set(anio, festivos);
  return festivos;
}

/** The holiday on a date (YYYY-MM-DD), if any. */
export function festivoEn(dia: string): Festivo | undefined {
  return festivosDe(Number(dia.slice(0, 4))).find((f) => f.fecha === dia);
}

export const esFestivo = (dia: string) => festivoEn(dia) !== undefined;
