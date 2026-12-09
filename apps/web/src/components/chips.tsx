import type { CursoVida, EstadoAdmision } from '@rutavital/shared';

const CURSOS: Record<CursoVida, { etiqueta: string; clase: string }> = {
  primera_infancia: { etiqueta: 'Primera infancia', clase: 'text-curso-primera-infancia bg-curso-primera-infancia/10' },
  infancia: { etiqueta: 'Infancia', clase: 'text-curso-infancia bg-curso-infancia/10' },
  adolescencia: { etiqueta: 'Adolescencia', clase: 'text-curso-adolescencia bg-curso-adolescencia/10' },
  juventud: { etiqueta: 'Juventud', clase: 'text-curso-juventud bg-curso-juventud/10' },
  adultez: { etiqueta: 'Adultez', clase: 'text-curso-adultez bg-curso-adultez/10' },
  vejez: { etiqueta: 'Vejez', clase: 'text-curso-vejez bg-curso-vejez/10' },
};

/** Plan: each life course has a soft chip with its short name, recognizable at a glance in the tray. */
export function CursoVidaChip({ curso }: { curso: CursoVida | null }) {
  if (!curso) return null;
  const c = CURSOS[curso];
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${c.clase}`}>{c.etiqueta}</span>;
}

const ESTADOS: Record<EstadoAdmision, { etiqueta: string; clase: string }> = {
  registrada: { etiqueta: 'Registrada', clase: 'text-texto-suave bg-borde/60' },
  activada: { etiqueta: 'Activada', clase: 'text-primario bg-primario-tenue' },
  en_atencion: { etiqueta: 'En atención', clase: 'text-advertencia bg-advertencia/10' },
  cerrada: { etiqueta: 'Cerrada', clase: 'text-exito bg-exito/10' },
  anulada: { etiqueta: 'Anulada', clase: 'text-peligro bg-peligro/10' },
  no_asistio: { etiqueta: 'No asistió', clase: 'text-texto-suave bg-borde/60' },
};

export function EstadoAdmisionChip({ estado }: { estado: EstadoAdmision }) {
  const e = ESTADOS[estado];
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${e.clase}`}>{e.etiqueta}</span>;
}
