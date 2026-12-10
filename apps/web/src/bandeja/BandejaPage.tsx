import { useQuery } from '@tanstack/react-query';
import { edadEnAnios, hoyEnBogota } from '@rutavital/shared';
import { ChevronDown, LoaderCircle, Stethoscope } from 'lucide-react';
import { useId, useState } from 'react';
import type { Admision } from '../admisiones/admision';
import { Soportes } from '../admisiones/Soportes';
import { CursoVidaChip, EstadoAdmisionChip } from '../components/chips';
import { TIPO_ATENCION_ETIQUETA } from '../components/etiquetas';
import { Alert, Button } from '../components/ui';
import { api, session } from '../lib/api';

/** New arrivals show up without reloading the page. */
const REFRESCO_MS = 60_000;

const edad = (nacimiento: string) => {
  const anios = edadEnAnios(nacimiento, hoyEnBogota());
  return anios === 1 ? '1 año' : `${anios} años`;
};

/** Plan: the professional sees today's activated patients in arrival order. Opening the attention comes with the clinical record (Fase 3). */
export function BandejaPage() {
  const { data, isPending, error } = useQuery({
    queryKey: ['bandeja', session.sede()],
    queryFn: () => api.get<Admision[]>('/bandeja'),
    refetchInterval: REFRESCO_MS,
  });

  return (
    <section className="mx-auto w-full max-w-7xl space-y-6" aria-labelledby="bandeja-titulo">
      <header className="flex items-start gap-4 rounded-2xl border border-borde bg-superficie p-5 shadow-sm sm:p-6">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primario-tenue text-primario">
          <Stethoscope aria-hidden className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="mb-1 text-sm font-medium text-primario">Atención clínica</p>
          <h1 id="bandeja-titulo" className="text-2xl font-semibold tracking-tight sm:text-3xl">Mi bandeja</h1>
          <p className="mt-1 text-sm text-texto-suave">Consulte los pacientes de hoy y sus soportes. La lista se actualiza automáticamente.</p>
        </div>
      </header>

      {isPending && (
        <div role="status" className="flex min-h-32 items-center justify-center gap-3 rounded-2xl border border-borde bg-superficie p-4 text-sm text-texto-suave">
          <LoaderCircle aria-hidden className="size-5 shrink-0 text-primario motion-safe:animate-spin" />
          Cargando bandeja…
        </div>
      )}
      {error && <Alert tono="error">{error.message}</Alert>}
      {data?.length === 0 && (
        <div className="rv-appear rounded-2xl border border-dashed border-borde bg-superficie px-5 py-10 text-center">
          <h2 className="font-semibold">No tiene pacientes activados para hoy.</h2>
          <p className="mt-1 text-sm text-texto-suave">Las nuevas admisiones asignadas aparecerán aquí.</p>
        </div>
      )}
      {data && data.length > 0 && (
        <div className="rv-appear rounded-2xl border border-borde bg-superficie shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-borde px-4 py-4 sm:px-5">
            <div>
              <h2 id="bandeja-atenciones" className="font-semibold">Atenciones de hoy</h2>
              <p className="mt-1 text-sm text-texto-suave">En orden de llegada</p>
            </div>
            <span className="rounded-full bg-primario-tenue px-3 py-1 text-sm font-medium text-primario">
              {data.length} {data.length === 1 ? 'atención' : 'atenciones'}
            </span>
          </div>
          <ol role="list" aria-labelledby="bandeja-atenciones" className="divide-y divide-borde">
            {data.map((a, i) => (
              <FilaBandeja key={a.id} admision={a} turno={i + 1} />
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}

function FilaBandeja({ admision: a, turno }: { admision: Admision; turno: number }) {
  const [verSoportes, setVerSoportes] = useState(false);
  const idSoportes = useId();
  const nombre = `${a.paciente.nombres} ${a.paciente.apellidos}`;
  return (
    <li>
      <div className="flex flex-col gap-3 px-4 py-4 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-primario-tenue text-sm font-semibold tabular-nums text-primario">
            <span className="sr-only">Turno </span>{turno}
          </span>
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <p className="font-semibold">{nombre}</p>
            <p className="text-sm text-texto-suave">
              {a.paciente.tipoDoc} {a.paciente.numDoc} · {edad(a.paciente.fechaNacimiento)}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <CursoVidaChip curso={a.cursoVida} />
              {a.tipoAtencion && <span className="text-xs text-texto-suave">{TIPO_ATENCION_ETIQUETA[a.tipoAtencion]}</span>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 lg:shrink-0">
          <EstadoAdmisionChip estado={a.estado} />
          <Button type="button" variant="contorno" aria-expanded={verSoportes} aria-controls={idSoportes} aria-label={`Ver soportes de ${nombre}`} onClick={() => setVerSoportes((v) => !v)}>
            Soportes
            <ChevronDown aria-hidden className={`size-4 shrink-0 motion-safe:transition-transform ${verSoportes ? 'rotate-180' : ''}`} />
          </Button>
        </div>
      </div>
      <div id={idSoportes} hidden={!verSoportes} className="border-t border-borde bg-fondo p-4 sm:px-5">
        {verSoportes && <Soportes admisionId={a.id} puedeSubir={false} />}
      </div>
    </li>
  );
}
