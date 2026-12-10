import { ArrowRight, CalendarDays, Clock3, HeartPulse } from 'lucide-react';
import { Link } from 'react-router';
import { useAuth } from '../auth/auth';
import { useModulos } from './modulos';

const descripciones: Record<string, string> = {
  '/agenda': 'Revise las atenciones programadas y organice el día.',
  '/pacientes': 'Encuentre y administre la información de sus pacientes.',
  '/admisiones': 'Gestione los ingresos y el recorrido de cada admisión.',
  '/caja': 'Consulte los recaudos y mantenga los pagos al día.',
};

function fechaActual(): string {
  return new Intl.DateTimeFormat('es-CO', {
    dateStyle: 'full',
    timeZone: 'America/Bogota',
  }).format(new Date());
}

/** Landing page: welcoming entry point with shortcuts to modules available at the active sede. */
export function InicioPage() {
  const { estado } = useAuth();
  const modulos = useModulos().filter((m) => m.ruta !== '/');
  if (estado.paso !== 'listo') return null;

  const agenda = modulos.find((modulo) => modulo.ruta === '/agenda');

  return (
    <section className="mx-auto w-full max-w-7xl space-y-8 md:space-y-10">
      <div className="rv-appear relative isolate overflow-hidden rounded-2xl bg-primario px-6 py-7 text-primario-contraste shadow-lg shadow-primario/10 sm:px-9 sm:py-9 lg:px-12 lg:py-11">
        <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-20 -z-10 size-64 rounded-full border border-white/10 sm:size-80" />
        <div aria-hidden="true" className="pointer-events-none absolute -right-2 -top-12 -z-10 size-48 rounded-full border border-white/10 sm:size-64" />
        <div className="relative max-w-3xl">
          <p className="mb-3 flex items-center gap-2 text-sm font-medium text-primario-contraste">
            <CalendarDays aria-hidden="true" className="size-4" />
            <span className="capitalize">{fechaActual()}</span>
          </p>
          <h1 className="max-w-2xl text-3xl font-semibold tracking-tight sm:text-4xl">
            Hola, {estado.usuario.nombres}
          </h1>
          <p className="mt-3 max-w-xl text-base leading-7 text-primario-contraste sm:text-lg">
            Su jornada de atención empieza aquí. Acceda rápidamente a las herramientas de su equipo.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3 text-sm text-primario-contraste">
            <span className="inline-flex items-center gap-2 rounded-full border border-primario-contraste/20 bg-primario-contraste/10 px-3 py-1.5">
              <HeartPulse aria-hidden="true" className="size-4" />
              {estado.sede.nombre}
            </span>
            {agenda && (
              <Link
                to={agenda.ruta}
                className="inline-flex min-h-11 items-center gap-2 rounded-control bg-primario-tenue px-4 font-semibold text-primario transition-transform hover:-translate-y-0.5 focus-visible:outline-primario-contraste"
              >
                <Clock3 aria-hidden="true" className="size-4" />
                Ir a la agenda
                <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            )}
          </div>
        </div>
      </div>

      <div>
        <div className="mb-5 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">Tus espacios de trabajo</h2>
            <p className="mt-1 text-sm text-texto-suave">Seleccione un módulo para continuar con su jornada.</p>
          </div>
          <span className="text-sm text-texto-suave">{modulos.length} {modulos.length === 1 ? 'módulo disponible' : 'módulos disponibles'}</span>
        </div>

        {modulos.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-borde bg-superficie px-6 py-10 text-center">
            <HeartPulse aria-hidden="true" className="mx-auto mb-3 size-7 text-texto-suave" />
            <p className="font-medium">Todavía no hay módulos disponibles</p>
            <p className="mt-1 text-sm text-texto-suave">Tu rol no tiene módulos asignados en esta sede.</p>
          </div>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {modulos.map(({ ruta, etiqueta, icono: Icono }, index) => (
              <li key={ruta} className="rv-appear h-full" style={{ animationDelay: `${index * 70}ms` }}>
                <Link
                  to={ruta}
                  className="group flex h-full min-h-40 flex-col rounded-2xl border border-borde bg-superficie p-5 shadow-sm transition-all duration-200 hover:-translate-y-1 hover:border-primario/30 hover:shadow-lg hover:shadow-primario/8 focus-visible:ring-2 focus-visible:ring-primario sm:p-6"
                >
                  <span className="mb-5 flex size-11 items-center justify-center rounded-xl bg-primario-tenue text-primario transition-transform duration-200 group-hover:scale-105">
                    <Icono aria-hidden="true" className="size-5" />
                  </span>
                  <span className="flex items-center justify-between gap-3 font-semibold">
                    {etiqueta}
                    <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-texto-suave transition-transform duration-200 group-hover:translate-x-1 group-hover:text-primario" />
                  </span>
                  <span className="mt-2 text-sm leading-6 text-texto-suave">
                    {descripciones[ruta] ?? 'Abra este módulo para continuar con sus tareas.'}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
