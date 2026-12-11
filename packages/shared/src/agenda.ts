/**
 * Citas S10: what an agenda gives each doctor on each date — the work schedule of the
 * weekday, unless the date is excluded or customized for this agenda only.
 */
export interface BloqueDia {
  horaInicio: string;
  horaFin: string;
}

export interface DiaPlanificado {
  fecha: string;
  bloques: BloqueDia[];
  duracionMinutos: number;
  /** True when this agenda changes the date's blocks or minutes. */
  personalizado: boolean;
}

const DIA_MS = 86_400_000;

/** Calendar days from `desde` to `hasta` (inclusive), as YYYY-MM-DD. */
export function diasDelRango(desde: string, hasta: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${desde}T00:00:00Z`); t <= Date.parse(`${hasta}T00:00:00Z`); t += DIA_MS) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

/** ISO weekday of a calendar day: 1 = Monday … 7 = Sunday. */
export const diaSemanaDe = (dia: string) => new Date(`${dia}T00:00:00Z`).getUTCDay() || 7;

export function planificarMedico(p: {
  bloquesHorario: (BloqueDia & { diaSemana: number })[];
  desde: string;
  hasta: string;
  duracionGeneral: number;
  fechasExcluidas: string[];
  medico: { duracionMinutos?: number; fechasExcluidas?: string[]; dias?: { fecha: string; bloques: BloqueDia[]; duracionMinutos?: number }[] };
}): DiaPlanificado[] {
  const excluidas = new Set([...p.fechasExcluidas, ...(p.medico.fechasExcluidas ?? [])]);
  const duracion = p.medico.duracionMinutos ?? p.duracionGeneral;
  const plan: DiaPlanificado[] = [];
  for (const fecha of diasDelRango(p.desde, p.hasta)) {
    if (excluidas.has(fecha)) continue;
    const propio = p.medico.dias?.find((d) => d.fecha === fecha);
    if (propio) {
      plan.push({ fecha, bloques: propio.bloques, duracionMinutos: propio.duracionMinutos ?? duracion, personalizado: true });
      continue;
    }
    const semana = diaSemanaDe(fecha);
    const bloques = p.bloquesHorario
      .filter((b) => b.diaSemana === semana)
      .sort((a, b) => a.horaInicio.localeCompare(b.horaInicio))
      .map(({ horaInicio, horaFin }) => ({ horaInicio, horaFin }));
    if (bloques.length > 0) plan.push({ fecha, bloques, duracionMinutos: duracion, personalizado: false });
  }
  return plan;
}
