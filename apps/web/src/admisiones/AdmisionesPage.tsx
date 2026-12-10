import { ArrowRight, CalendarDays, ClipboardList, Search, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router';
import { usePermisos } from '../app/modulos';

interface Paso {
  ruta: string;
  titulo: string;
  descripcion: string;
  icono: LucideIcon;
  permiso: string;
}

const PASOS: Paso[] = [
  {
    ruta: '/pacientes',
    titulo: 'Buscar paciente',
    descripcion: 'Busque por documento y use «Registrar admisión» en su ficha para registrar la llegada.',
    icono: Search,
    permiso: 'paciente.leer',
  },
  {
    ruta: '/agenda',
    titulo: 'Ver agenda',
    descripcion: 'Las admisiones del día, por profesional. Abra cualquiera para activarla o anularla.',
    icono: CalendarDays,
    permiso: 'agenda.leer',
  },
];

/** There is no admissions list: an admission starts from the patient, and the day's are in the agenda. */
export function AdmisionesPage() {
  const permisos = usePermisos();
  const pasos = PASOS.filter((p) => permisos.has(p.permiso));

  return (
    <section aria-labelledby="admisiones-titulo" className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <header className="flex items-start gap-4 rounded-2xl border border-borde bg-superficie p-5 shadow-sm sm:p-6">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primario-tenue text-primario">
          <ClipboardList aria-hidden className="size-5" />
        </span>
        <div className="min-w-0">
          <h1 id="admisiones-titulo" className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Admisiones
          </h1>
          <p className="mt-1 text-sm text-texto-suave">Una admisión empieza en la ficha del paciente y sigue en la agenda del día.</p>
        </div>
      </header>

      <ul className="grid gap-4 sm:grid-cols-2">
        {pasos.map(({ ruta, titulo, descripcion, icono: Icono }, index) => (
          <li key={ruta} className="rv-appear h-full" style={{ animationDelay: `${index * 70}ms` }}>
            <Link
              to={ruta}
              className="group flex h-full min-h-40 flex-col rounded-2xl border border-borde bg-superficie p-5 shadow-sm transition-all duration-200 hover:-translate-y-1 hover:border-primario/30 hover:shadow-lg hover:shadow-primario/8 focus-visible:ring-2 focus-visible:ring-primario sm:p-6"
            >
              <span className="mb-5 flex size-11 items-center justify-center rounded-xl bg-primario-tenue text-primario transition-transform duration-200 group-hover:scale-105">
                <Icono aria-hidden className="size-5" />
              </span>
              <span className="flex items-center justify-between gap-3 font-semibold">
                {titulo}
                <ArrowRight
                  aria-hidden
                  className="size-4 shrink-0 text-texto-suave transition-transform duration-200 group-hover:translate-x-1 group-hover:text-primario"
                />
              </span>
              <span className="mt-2 text-sm leading-6 text-texto-suave">{descripcion}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
