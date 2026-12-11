import { CalendarClock, CalendarCog, CalendarDays, CalendarPlus, ClipboardList, Clock3, House, Stethoscope, Users, Wallet, type LucideIcon } from 'lucide-react';
import { useAuth } from '../auth/auth';

export interface Modulo {
  ruta: string;
  etiqueta: string;
  icono: LucideIcon;
  /** Permission needed in the active sede; none = always visible. */
  permiso?: string;
  /** Submodules, shown under the module while it is open. */
  hijos?: Modulo[];
}

/** Icons from the plan's table (Lucide); Wallet stands for the cash desk. */
export const MODULOS: Modulo[] = [
  { ruta: '/', etiqueta: 'Inicio', icono: House },
  { ruta: '/agenda', etiqueta: 'Agenda', icono: CalendarDays, permiso: 'agenda.leer' },
  { ruta: '/pacientes', etiqueta: 'Pacientes', icono: Users, permiso: 'paciente.leer' },
  { ruta: '/citas', etiqueta: 'Citas', icono: CalendarClock, permiso: 'cita.gestionar' },
  { ruta: '/admisiones', etiqueta: 'Admisiones', icono: ClipboardList, permiso: 'admision.gestionar' },
  { ruta: '/caja', etiqueta: 'Caja', icono: Wallet, permiso: 'caja.recaudar' },
  { ruta: '/bandeja', etiqueta: 'Mi bandeja', icono: Stethoscope, permiso: 'hc.escribir' },
  {
    ruta: '/agenda-medica',
    etiqueta: 'Agenda médica',
    icono: CalendarCog,
    permiso: 'agenda.configurar',
    hijos: [
      { ruta: '/agenda-medica/horario-laboral', etiqueta: 'Horario laboral', icono: Clock3, permiso: 'agenda.configurar' },
      { ruta: '/agenda-medica/generar', etiqueta: 'Generar agenda', icono: CalendarPlus, permiso: 'agenda.configurar' },
    ],
  },
];

/** Permissions of the signed-in user in the active sede (the API checks them again on every request). */
export function usePermisos(): Set<string> {
  const { estado } = useAuth();
  return new Set(estado.paso === 'listo' ? estado.sede.permisos : []);
}

export function useModulos(): Modulo[] {
  const permisos = usePermisos();
  const puede = (m: Modulo) => !m.permiso || permisos.has(m.permiso);
  return MODULOS.filter(puede).map((m) => (m.hijos ? { ...m, hijos: m.hijos.filter(puede) } : m));
}
