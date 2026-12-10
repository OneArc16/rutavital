import { useQuery } from '@tanstack/react-query';
import { CalendarClock } from 'lucide-react';
import { useId } from 'react';
import { Link } from 'react-router';
import { TIPO_ATENCION_ETIQUETA } from '../components/etiquetas';
import { api, session } from '../lib/api';
import { fechaHora } from '../lib/formato';
import type { Cita } from './cita';

/** Citas S6: on the patient card, the upcoming appointments and a shortcut to assign one. */
export function ProximasCitas({ pacienteId, tipoDoc, numDoc }: { pacienteId: string; tipoDoc: string; numDoc: string }) {
  const id = useId();
  const citas = useQuery({
    queryKey: ['citas', session.sede(), 'paciente', pacienteId],
    queryFn: () => api.get<Cita[]>(`/pacientes/${pacienteId}/citas`),
  });

  return (
    <section aria-labelledby={id} className="border-t border-borde px-4 py-4 text-sm sm:px-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h3 id={id} className="font-semibold">
          Próximas citas
        </h3>
        <Link
          to={`/citas?${new URLSearchParams({ tipoDoc, numDoc })}`}
          className="inline-flex min-h-10 items-center gap-2 rounded-control border border-borde px-4 font-medium transition-colors hover:bg-primario-tenue"
        >
          <CalendarClock aria-hidden className="size-4" /> Asignar cita
        </Link>
      </div>
      {citas.data?.length === 0 && <p className="rounded-xl border border-dashed border-borde px-4 py-5 text-center text-texto-suave">Sin citas pendientes.</p>}
      {citas.data && citas.data.length > 0 && (
        <ul role="list" className="grid gap-3 sm:grid-cols-2">
          {citas.data.map((c) => (
            <li key={c.id} className="rounded-xl border border-borde bg-fondo p-4">
              <p className="font-semibold">{fechaHora(c.inicio)}</p>
              <p className="mt-1 text-texto-suave">
                {c.profesional.nombre}
                {c.tipoAtencion && ` · ${TIPO_ATENCION_ETIQUETA[c.tipoAtencion]}`}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
