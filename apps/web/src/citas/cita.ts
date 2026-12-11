import type { NombresPaciente, TipoAtencion } from '@rutavital/shared';

/** ISO weekdays: index 0 is Monday (diaSemana 1) … index 6 is Sunday (7). */
export const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'] as const;

export type EstadoCita = 'asignada' | 'cumplida' | 'cancelada' | 'no_asistio';

export const ESTADO_CITA: Record<EstadoCita, { etiqueta: string; clase: string }> = {
  asignada: { etiqueta: 'Asignada', clase: 'text-primario bg-primario-tenue' },
  cumplida: { etiqueta: 'Cumplida', clase: 'text-exito bg-exito/10' },
  cancelada: { etiqueta: 'Cancelada', clase: 'text-peligro bg-peligro/10' },
  no_asistio: { etiqueta: 'No asistió', clase: 'text-texto-suave bg-borde/60' },
};

export interface Cita {
  id: string;
  estado: EstadoCita;
  inicio: string;
  fin: string;
  tipoAtencion: TipoAtencion | null;
  nota: string | null;
  motivoCancelacion: string | null;
  admisionId: string | null;
  pacienteId: string;
  profesionalId: string;
  paciente: NombresPaciente & { id: string; tipoDoc: string; numDoc: string };
  profesional: { id: string; profesion: string; nombre: string };
}

export interface Cupo {
  id: string;
  inicio: string;
  fin: string;
  libre: boolean;
}
