import { useQuery } from '@tanstack/react-query';
import { type CursoVida, type EstadoAdmision, hoyEnBogota, nombreCompleto, type TipoAtencion } from '@rutavital/shared';
import { CalendarDays, LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { usePermisos } from '../app/modulos';
import { CursoVidaChip, EstadoAdmisionChip } from '../components/chips';
import { TIPO_ATENCION_ETIQUETA } from '../components/etiquetas';
import { Alert } from '../components/ui';
import { api, session } from '../lib/api';

interface AdmisionAgenda {
  id: string;
  estado: EstadoAdmision;
  tipoAtencion: TipoAtencion | null;
  cursoVida: CursoVida | null;
  paciente: { id: string; tipoDoc: string; numDoc: string; primerApellido: string; segundoApellido?: string | null; primerNombre: string; segundoNombre?: string | null };
}

interface Agenda {
  fecha: string;
  profesionales: { profesional: { id: string; nombre: string; profesion: string }; admisiones: AdmisionAgenda[] }[];
}

/** Plan: "Agenda del día: lista por profesional con estado de cada paciente". */
export function AgendaPage() {
  const [fecha, setFecha] = useState(hoyEnBogota);
  const puedeAbrir = usePermisos().has('admision.gestionar');
  const { data, isPending, error } = useQuery({
    queryKey: ['agenda', session.sede(), fecha],
    queryFn: () => api.get<Agenda>(`/agenda?fecha=${fecha}`),
  });

  return (
    <section className="mx-auto w-full max-w-7xl space-y-6" aria-labelledby="agenda-title">
      <header className="flex flex-col gap-5 rounded-2xl border border-borde bg-superficie p-5 shadow-sm sm:flex-row sm:items-end sm:justify-between sm:p-6">
        <div className="flex items-start gap-4">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primario-tenue text-primario">
            <CalendarDays aria-hidden="true" className="size-5" />
          </span>
          <div>
            <p className="mb-1 text-sm font-medium text-primario">Organización de atenciones</p>
            <h1 id="agenda-title" className="text-2xl font-semibold tracking-tight sm:text-3xl">Agenda del día</h1>
            <p className="mt-1 text-sm text-texto-suave">Consulte las atenciones agrupadas por profesional.</p>
          </div>
        </div>
        <label className="flex w-full flex-col gap-1.5 text-sm font-medium sm:w-auto">
          Fecha
          <input
            type="date"
            value={fecha}
            onChange={(e) => e.target.value && setFecha(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-borde bg-fondo px-3 font-normal text-texto outline-none transition-colors focus-visible:border-primario focus-visible:ring-2 focus-visible:ring-primario/20 sm:w-48"
          />
        </label>
      </header>

      {isPending && (
        <div role="status" aria-label="Cargando agenda" className="flex min-h-32 items-center justify-center gap-3 rounded-2xl border border-borde bg-superficie text-sm text-texto-suave">
          <LoaderCircle aria-hidden="true" className="size-5 animate-spin text-primario" />
          Cargando agenda...
        </div>
      )}
      {error && <Alert tono="error">{error.message}</Alert>}
      {data && data.profesionales.length === 0 && (
        <div className="rv-appear rounded-2xl border border-dashed border-borde bg-superficie px-6 py-12 text-center">
          <span className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-primario-tenue text-primario">
            <CalendarDays aria-hidden="true" className="size-5" />
          </span>
          <h2 className="font-semibold">No hay atenciones para esta fecha</h2>
          <p className="mt-1 text-sm text-texto-suave">Seleccione otra fecha para consultar la agenda.</p>
        </div>
      )}

      <div className="space-y-4">
        {data?.profesionales.map(({ profesional, admisiones }, index) => (
          <article
            key={profesional.id}
            className="rv-appear overflow-hidden rounded-2xl border border-borde bg-superficie shadow-sm"
            style={{ animationDelay: `${index * 70}ms` }}
          >
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-borde px-4 py-4 sm:px-5">
              <div className="flex min-w-0 items-center gap-3">
                <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primario-tenue text-sm font-semibold text-primario">
                  {profesional.nombre.split(/\s+/).slice(0, 2).map((parte) => parte.charAt(0)).join('').toUpperCase()}
                </span>
                <div className="min-w-0">
                  <h2 className="truncate font-semibold">{profesional.nombre}</h2>
                  <p className="text-sm text-texto-suave">
                    {profesional.profesion === 'enfermeria' ? 'Enfermería' : 'Medicina'}
                  </p>
                </div>
              </div>
              <span className="rounded-full bg-fondo px-3 py-1 text-xs font-medium text-texto-suave">
                {admisiones.length} {admisiones.length === 1 ? 'atención' : 'atenciones'}
              </span>
            </header>

            <ul className="divide-y divide-borde">
              {admisiones.map((a) => (
                <li key={a.id} className="grid gap-3 p-4 transition-colors hover:bg-fondo/70 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <span className="min-w-0 font-semibold">
                        {puedeAbrir ? (
                          <Link to={`/admisiones/${a.id}`} className="rounded-sm text-primario hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primario">
                            {nombreCompleto(a.paciente)}
                          </Link>
                        ) : (
                          nombreCompleto(a.paciente)
                        )}
                      </span>
                      <span className="text-xs text-texto-suave">
                        {a.paciente.tipoDoc} {a.paciente.numDoc}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {a.tipoAtencion && (
                        <span className="rounded-full bg-fondo px-2.5 py-1 text-xs text-texto-suave">
                          {TIPO_ATENCION_ETIQUETA[a.tipoAtencion]}
                        </span>
                      )}
                      <CursoVidaChip curso={a.cursoVida} />
                    </div>
                  </div>
                  <div className="flex sm:justify-end">
                    <EstadoAdmisionChip estado={a.estado} />
                  </div>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </section>
  );
}
