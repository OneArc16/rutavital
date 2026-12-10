import { useQuery } from '@tanstack/react-query';
import { hoyEnBogota, type CursoVida, type EstadoAdmision, type TipoAtencion } from '@rutavital/shared';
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
  paciente: { id: string; tipoDoc: string; numDoc: string; nombres: string; apellidos: string };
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
    <section>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <CalendarDays aria-hidden className="size-5 text-primario" /> Agenda del día
        </h1>
        <label className="flex flex-col gap-1 text-sm">
          Fecha
          <input
            type="date"
            value={fecha}
            onChange={(e) => e.target.value && setFecha(e.target.value)}
            className="min-h-10 rounded-control border border-borde bg-superficie px-3"
          />
        </label>
      </div>

      {isPending && <LoaderCircle aria-label="Cargando agenda" className="size-6 animate-spin text-primario" />}
      {error && <Alert tono="error">{error.message}</Alert>}
      {data && data.profesionales.length === 0 && <p className="text-texto-suave">No hay atenciones para esta fecha.</p>}

      <div className="flex flex-col gap-4">
        {data?.profesionales.map(({ profesional, admisiones }) => (
          <article key={profesional.id} className="rounded-control border border-borde bg-superficie">
            <header className="flex items-baseline justify-between border-b border-borde px-4 py-3">
              <h2 className="font-medium">{profesional.nombre}</h2>
              <span className="text-sm text-texto-suave">{profesional.profesion === 'enfermeria' ? 'Enfermería' : 'Medicina'}</span>
            </header>
            <ul>
              {admisiones.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-3 border-b border-borde px-4 py-2 text-sm last:border-b-0">
                  <span className="min-w-48 font-medium">
                    {puedeAbrir ? (
                      <Link to={`/admisiones/${a.id}`} className="text-primario hover:underline">
                        {a.paciente.nombres} {a.paciente.apellidos}
                      </Link>
                    ) : (
                      `${a.paciente.nombres} ${a.paciente.apellidos}`
                    )}
                  </span>
                  <span className="text-texto-suave">
                    {a.paciente.tipoDoc} {a.paciente.numDoc}
                  </span>
                  {a.tipoAtencion && <span className="text-texto-suave">{TIPO_ATENCION_ETIQUETA[a.tipoAtencion]}</span>}
                  <CursoVidaChip curso={a.cursoVida} />
                  <span className="ml-auto">
                    <EstadoAdmisionChip estado={a.estado} />
                  </span>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </section>
  );
}
