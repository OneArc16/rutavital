import { useQuery } from '@tanstack/react-query';
import { edadEnAnios, hoyEnBogota } from '@rutavital/shared';
import { LoaderCircle, Stethoscope } from 'lucide-react';
import { useState } from 'react';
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
    <section className="flex max-w-4xl flex-col gap-4">
      <h1 className="flex items-center gap-2 text-xl font-semibold">
        <Stethoscope aria-hidden className="size-5 text-primario" /> Mi bandeja
      </h1>
      {isPending && <LoaderCircle aria-label="Cargando bandeja" className="size-6 animate-spin text-primario" />}
      {error && <Alert tono="error">{error.message}</Alert>}
      {data?.length === 0 && <p className="text-texto-suave">No tiene pacientes activados para hoy.</p>}
      {data && data.length > 0 && (
        <ol className="flex flex-col gap-3">
          {data.map((a, i) => (
            <FilaBandeja key={a.id} admision={a} turno={i + 1} />
          ))}
        </ol>
      )}
    </section>
  );
}

function FilaBandeja({ admision: a, turno }: { admision: Admision; turno: number }) {
  const [verSoportes, setVerSoportes] = useState(false);
  const nombre = `${a.paciente.nombres} ${a.paciente.apellidos}`;
  return (
    <li className="rounded-control border border-borde bg-superficie">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <span aria-label={`Turno ${turno}`} className="grid size-8 place-items-center rounded-full bg-primario-tenue text-sm font-semibold text-primario">
          {turno}
        </span>
        <div className="flex min-w-48 flex-col">
          <span className="font-medium">{nombre}</span>
          <span className="text-sm text-texto-suave">
            {a.paciente.tipoDoc} {a.paciente.numDoc} · {edad(a.paciente.fechaNacimiento)}
          </span>
        </div>
        <CursoVidaChip curso={a.cursoVida} />
        {a.tipoAtencion && <span className="text-sm text-texto-suave">{TIPO_ATENCION_ETIQUETA[a.tipoAtencion]}</span>}
        <span className="ml-auto flex items-center gap-3">
          <EstadoAdmisionChip estado={a.estado} />
          <Button variant="fantasma" aria-expanded={verSoportes} aria-label={`Ver soportes de ${nombre}`} onClick={() => setVerSoportes((v) => !v)}>
            Soportes
          </Button>
        </span>
      </div>
      {verSoportes && (
        <div className="border-t border-borde p-3">
          <Soportes admisionId={a.id} puedeSubir={false} />
        </div>
      )}
    </li>
  );
}
