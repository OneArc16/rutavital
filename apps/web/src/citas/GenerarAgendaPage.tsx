import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { bloqueoSchema } from '@rutavital/shared';
import { CalendarOff, History, LoaderCircle, Trash2 } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { ConstructorAgenda, etiquetaDia } from './ConstructorAgenda';
import type { Profesional } from '../admisiones/admision';
import { Alert, Button, Field, Select } from '../components/ui';
import { api, session } from '../lib/api';
import { fechaHora } from '../lib/formato';
import { notificar } from '../lib/notificar';

interface Generacion {
  id: string;
  modalidad?: 'presencial' | 'teleconsulta';
  desde: string;
  hasta: string;
  duracionMinutos: number;
  profesionales: number;
  cupos: number;
  creadoEn?: string;
}

interface BloqueoVista {
  id: string;
  desde: string;
  hasta: string;
  motivo: string;
}

/** A datetime-local value ("2027-02-01T08:00") as an instant in Bogotá (always UTC−5). */
const enBogota = (local: string) => `${local}:00-05:00`;

/** Citas S8, S10: "Agenda médica" › "Generar agenda": the agenda builder, plus generated agendas and blocks. */
export function GenerarAgendaPage() {
  const profesionales = useQuery({ queryKey: ['profesionales', session.sede()], queryFn: () => api.get<Profesional[]>('/profesionales') });
  return (
    <section aria-labelledby="generar-agenda-titulo" className="mx-auto flex w-full max-w-screen-2xl flex-col gap-6">
      {/* The sidebar already says where the user is; the title stays for screen readers. */}
      <h1 id="generar-agenda-titulo" className="sr-only">
        Generar agenda
      </h1>
      <ConstructorAgenda />
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Generaciones />
        <Bloqueos profesionales={profesionales.data ?? []} />
      </div>
    </section>
  );
}

function Tarjeta({ titulo, descripcion, icono, children }: { titulo: string; descripcion: string; icono: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="rv-appear rounded-2xl border border-borde bg-superficie shadow-sm">
      <header className="flex items-start gap-3 border-b border-borde px-4 py-4 sm:px-5">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primario-tenue text-primario">{icono}</span>
        <div>
          <h2 id={id} className="text-lg font-semibold tracking-tight">
            {titulo}
          </h2>
          <p className="mt-1 text-sm text-texto-suave">{descripcion}</p>
        </div>
      </header>
      {children}
    </section>
  );
}

function Generaciones() {
  const lista = useQuery({ queryKey: ['agendas', session.sede(), 'generaciones'], queryFn: () => api.get<Generacion[]>('/agendas/generaciones') });
  return (
    <Tarjeta titulo="Agendas creadas" descripcion="Las últimas agendas creadas en esta sede." icono={<History aria-hidden className="size-4" />}>
      {lista.isPending && (
        <p role="status" className="flex items-center justify-center gap-3 px-4 py-8 text-sm text-texto-suave">
          <LoaderCircle aria-hidden className="size-5 text-primario motion-safe:animate-spin" /> Cargando…
        </p>
      )}
      {lista.error && (
        <div className="p-4">
          <Alert tono="error">{lista.error.message}</Alert>
        </div>
      )}
      {lista.data?.length === 0 && <p className="px-4 py-8 text-center text-sm text-texto-suave">Todavía no se ha creado ninguna agenda.</p>}
      {lista.data && lista.data.length > 0 && (
        <ul role="list" className="divide-y divide-borde text-sm">
          {lista.data.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 sm:px-5">
              <span className="font-medium tabular-nums">
                {etiquetaDia(g.desde)} a {etiquetaDia(g.hasta)}
              </span>
              <span className="text-texto-suave">
                {g.modalidad === 'teleconsulta' ? 'Teleconsulta' : 'Presencial'} · cupos de {g.duracionMinutos} min · {g.profesionales} {g.profesionales === 1 ? 'médico' : 'médicos'}
              </span>
              <span className="ml-auto font-semibold tabular-nums">{g.cupos} cupos</span>
              {g.creadoEn && <span className="w-full text-xs text-texto-suave">Generada {fechaHora(g.creadoEn)}</span>}
            </li>
          ))}
        </ul>
      )}
    </Tarjeta>
  );
}

function Bloqueos({ profesionales }: { profesionales: Profesional[] }) {
  const queryClient = useQueryClient();
  const [profesionalId, setProfesionalId] = useState('');
  const clave = ['bloqueos', profesionalId];
  const lista = useQuery({ queryKey: clave, queryFn: () => api.get<BloqueoVista[]>(`/profesionales/${profesionalId}/bloqueos`), enabled: Boolean(profesionalId) });
  const [v, setV] = useState({ desde: '', hasta: '', motivo: '' });
  const [errores, setErrores] = useState<Record<string, string>>({});

  const crear = useMutation({
    mutationFn: (body: object) => api.post(`/profesionales/${profesionalId}/bloqueos`, body),
    onSuccess: () => {
      notificar.exito('Bloqueo registrado', 'Los cupos libres de ese periodo se desactivaron.');
      setV({ desde: '', hasta: '', motivo: '' });
      void queryClient.invalidateQueries({ queryKey: clave });
    },
  });
  const quitar = useMutation({
    mutationFn: (id: string) => api.patch(`/bloqueos/${id}/desactivar`),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: clave }),
  });

  function enviar(e: FormEvent) {
    e.preventDefault();
    const datos = { desde: v.desde && enBogota(v.desde), hasta: v.hasta && enBogota(v.hasta), motivo: v.motivo.trim() };
    const r = bloqueoSchema.safeParse(datos);
    if (!r.success) {
      setErrores(
        Object.fromEntries(
          r.error.issues.map((i) => {
            const campo = String(i.path[0]);
            const vacio = !datos[campo as keyof typeof datos];
            return [campo, vacio ? 'Obligatorio.' : i.code === 'custom' ? i.message : campo === 'motivo' ? 'Entre 3 y 200 caracteres.' : 'Fecha y hora inválidas.'];
          }),
        ),
      );
      return;
    }
    setErrores({});
    crear.mutate(r.data);
  }

  return (
    <Tarjeta titulo="Bloqueos" descripcion="Periodos sin atención de un médico (vacaciones, reuniones): sus cupos libres se desactivan y no se generan." icono={<CalendarOff aria-hidden className="size-4" />}>
      <div className="flex flex-col gap-4 px-4 py-4 sm:px-5">
        <Select label="Médico" value={profesionalId} onChange={(e) => setProfesionalId(e.target.value)}>
          <option value="">Seleccione…</option>
          {profesionales.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nombre}
            </option>
          ))}
        </Select>
        {profesionalId && lista.data?.length === 0 && <p className="text-sm text-texto-suave">Sin bloqueos.</p>}
        {lista.data && lista.data.length > 0 && (
          <ul role="list" className="divide-y divide-borde rounded-xl border border-borde text-sm">
            {lista.data.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                <span className="font-medium">
                  {fechaHora(b.desde)} – {fechaHora(b.hasta)}
                </span>
                <span className="text-texto-suave">{b.motivo}</span>
                <Button variant="fantasma" className="ml-auto" aria-label={`Quitar bloqueo: ${b.motivo}`} onClick={() => quitar.mutate(b.id)} cargando={quitar.isPending && quitar.variables === b.id}>
                  <Trash2 aria-hidden className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        {profesionalId && (
          <form onSubmit={enviar} noValidate className="grid gap-4 sm:grid-cols-3">
            <Field label="Bloquear desde" type="datetime-local" value={v.desde} onChange={(e) => setV({ ...v, desde: e.target.value })} error={errores.desde} />
            <Field label="Bloquear hasta" type="datetime-local" value={v.hasta} onChange={(e) => setV({ ...v, hasta: e.target.value })} error={errores.hasta} />
            <Field label="Motivo" value={v.motivo} maxLength={200} onChange={(e) => setV({ ...v, motivo: e.target.value })} error={errores.motivo} />
            <div className="flex flex-col gap-3 sm:col-span-3">
              <div>
                <Button type="submit" variant="contorno" cargando={crear.isPending}>
                  Bloquear
                </Button>
              </div>
            </div>
          </form>
        )}
      </div>
    </Tarjeta>
  );
}
