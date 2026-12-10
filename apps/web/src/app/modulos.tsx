import { CalendarClock, CalendarDays, ClipboardList, Clock3, House, Stethoscope, Users, Wallet, type LucideIcon } from 'lucide-react';
import { useAuth } from '../auth/auth';

export interface Modulo {
  ruta: string;
  etiqueta: string;
  icono: LucideIcon;
  /** Permission needed in the active sede; none = always visible. */
  permiso?: string;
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
  { ruta: '/horarios', etiqueta: 'Horarios', icono: Clock3, permiso: 'agenda.configurar' },
];

/** Permissions of the signed-in user in the active sede (the API checks them again on every request). */
export function usePermisos(): Set<string> {
  const { estado } = useAuth();
  return new Set(estado.paso === 'listo' ? estado.sede.permisos : []);
}

export function useModulos(): Modulo[] {
  const permisos = usePermisos();
  return MODULOS.filter((m) => !m.permiso || permisos.has(m.permiso));
}
