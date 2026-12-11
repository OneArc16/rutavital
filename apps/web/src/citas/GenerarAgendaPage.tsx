import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { bloqueoSchema, generarAgendaSchema, hoyEnBogota } from '@rutavital/shared';
import { CalendarOff, CalendarPlus, History, LoaderCircle, Trash2 } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import type { Profesional } from '../admisiones/admision';
import { Alert, Button, Field, Select } from '../components/ui';
import { api, session } from '../lib/api';
import { fechaHora } from '../lib/formato';
import { notificar } from '../lib/notificar';

const DURACIONES = [10, 15, 20, 30, 40, 60];

interface Generacion {
  id: string;
  desde: string;
  hasta: string;
  duracionMinutos: number;
  profesionales: number;
  cupos: number;
  creadoEn?: string;
  detalle?: { profesionalId: string; nombre: string; horario: string | null; cupos: number; sinHorario: boolean }[];
}

interface BloqueoVista {
  id: string;
  desde: string;
  hasta: string;
  motivo: string;
}

const masDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** A datetime-local value ("2027-02-01T08:00") as an instant in Bogotá (always UTC−5). */
const enBogota = (local: string) => `${local}:00-05:00`;

/** Citas S8: "Agenda médica" › "Generar agenda": slots from the work schedules, plus generations and blocks. */
export function GenerarAgendaPage() {
  const profesionales = useQuery({ queryKey: ['profesionales', session.sede()], queryFn: () => api.get<Profesional[]>('/profesionales') });
  return (
    <section aria-labelledby="generar-agenda-titulo" className="mx-auto flex w-full max-w-screen-2xl flex-col gap-6">
      {/* The sidebar already says where the user is; the title stays for screen readers. */}
      <h1 id="generar-agenda-titulo" className="sr-only">
        Generar agenda
      </h1>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,32rem)_minmax(0,1fr)]">
        <FormularioGenerar profesionales={profesionales.data} cargando={profesionales.isPending} />
        <div className="flex flex-col gap-6">
          <Generaciones />
          <Bloqueos profesionales={profesionales.data ?? []} />
        </div>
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

function FormularioGenerar({ profesionales, cargando }: { profesionales?: Profesional[]; cargando: boolean }) {
  const id = useId();
  const queryClient = useQueryClient();
  const hoy = hoyEnBogota();
  const [desde, setDesde] = useState(hoy);
  const [hasta, setHasta] = useState(masDias(hoy, 6));
  const [duracion, setDuracion] = useState('20');
  /** Unchecked professionals; everyone else is included. */
  const [excluidos, setExcluidos] = useState<Set<string>>(new Set());
  const [errores, setErrores] = useState<Record<string, string>>({});

  const generar = useMutation({
    mutationFn: (body: object) => api.post<Generacion>('/agendas/generar', body),
    onSuccess: (g) => {
      void queryClient.invalidateQueries({ queryKey: ['agendas', session.sede()] });
      const sinHorario = g.detalle?.filter((d) => d.sinHorario).length ?? 0;
      notificar.exito(`Se crearon ${g.cupos} cupos`, `${g.profesionales} ${g.profesionales === 1 ? 'médico' : 'médicos'}, del ${g.desde} al ${g.hasta}.`);
      if (sinHorario > 0) notificar.aviso(`${sinHorario} ${sinHorario === 1 ? 'médico sin horario laboral' : 'médicos sin horario laboral'}`, 'No se les crearon cupos.');
    },
  });

  const elegidos = (profesionales ?? []).filter((p) => !excluidos.has(p.id)).map((p) => p.id);

  function enviar(e: FormEvent) {
    e.preventDefault();
    const r = generarAgendaSchema.safeParse({ desde, hasta, duracionMinutos: Number(duracion), profesionalIds: elegidos });
    const err: Record<string, string> = {};
    if (elegidos.length === 0) err.profesionalIds = 'Elija al menos un médico.';
    if (!r.success) for (const i of r.error.issues) err[String(i.path[0])] ??= i.message;
    setErrores(err);
    if (!r.success || Object.keys(err).length > 0) return;
    generar.mutate(r.data);
  }

  const alternar = (profesionalId: string) =>
    setExcluidos((x) => {
      const n = new Set(x);
      if (n.has(profesionalId)) n.delete(profesionalId);
      else n.add(profesionalId);
      return n;
    });

  return (
    <form aria-labelledby={id} onSubmit={enviar} noValidate className="rv-appear rounded-2xl border border-borde bg-superficie shadow-sm">
      <header className="flex items-start gap-3 border-b border-borde px-4 py-4 sm:px-5">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primario-tenue text-primario">
          <CalendarPlus aria-hidden className="size-4" />
        </span>
        <div>
          <h2 id={id} className="text-lg font-semibold tracking-tight">
            Generar agenda
          </h2>
          <p className="mt-1 text-sm text-texto-suave">Crea los cupos de cada médico con su horario particular o, si no tiene, el de la sede.</p>
        </div>
      </header>
      <div className="flex flex-col gap-5 px-4 py-5 sm:px-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Desde" type="date" min={hoy} value={desde} onChange={(e) => setDesde(e.target.value)} error={errores.desde} />
          <Field label="Hasta" type="date" min={desde} value={hasta} onChange={(e) => setHasta(e.target.value)} error={errores.hasta} />
        </div>
        <Select label="Duración del cupo" value={duracion} onChange={(e) => setDuracion(e.target.value)}>
          {DURACIONES.map((m) => (
            <option key={m} value={m}>
              {m} min
            </option>
          ))}
        </Select>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 flex w-full items-center justify-between text-sm font-medium">
            Médicos
            {profesionales && profesionales.length > 0 && (
              <button
                type="button"
                className="text-sm font-medium text-primario hover:underline"
                onClick={() => setExcluidos(excluidos.size === 0 ? new Set(profesionales.map((p) => p.id)) : new Set())}
              >
                {excluidos.size === 0 ? 'Quitar todos' : 'Elegir todos'}
              </button>
            )}
          </legend>
          {cargando && <p className="text-sm text-texto-suave">Cargando médicos…</p>}
          {profesionales?.length === 0 && <p className="text-sm text-texto-suave">No hay médicos en esta sede.</p>}
          <ul role="list" className="grid gap-2 sm:grid-cols-2">
            {profesionales?.map((p) => (
              <li key={p.id}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-borde px-3 text-sm has-checked:border-primario has-checked:bg-primario-tenue">
                  <input type="checkbox" checked={!excluidos.has(p.id)} onChange={() => alternar(p.id)} className="size-4 accent-[var(--primario)]" />
                  {p.nombre}
                </label>
              </li>
            ))}
          </ul>
          {errores.profesionalIds && <p className="text-sm text-peligro">{errores.profesionalIds}</p>}
        </fieldset>

        {generar.error && <Alert tono="error">{generar.error.message}</Alert>}
        {generar.data && <Resultado g={generar.data} />}
        <div>
          <Button type="submit" cargando={generar.isPending}>
            Generar agenda
          </Button>
        </div>
      </div>
    </form>
  );
}

function Resultado({ g }: { g: Generacion }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium">Resultado por médico</p>
      <ul role="list" className="divide-y divide-borde rounded-xl border border-borde text-sm">
        {g.detalle?.map((d) => (
          <li key={d.profesionalId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
            <span className="font-medium">{d.nombre}</span>
            <span className={d.sinHorario ? 'text-advertencia' : 'text-texto-suave'}>{d.sinHorario ? 'Sin horario laboral' : d.horario}</span>
            <span className="ml-auto font-semibold tabular-nums">{d.cupos} cupos</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Generaciones() {
  const lista = useQuery({ queryKey: ['agendas', session.sede(), 'generaciones'], queryFn: () => api.get<Generacion[]>('/agendas/generaciones') });
  return (
    <Tarjeta titulo="Agendas generadas" descripcion="Las últimas generaciones de esta sede." icono={<History aria-hidden className="size-4" />}>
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
      {lista.data?.length === 0 && <p className="px-4 py-8 text-center text-sm text-texto-suave">Todavía no se ha generado ninguna agenda.</p>}
      {lista.data && lista.data.length > 0 && (
        <ul role="list" className="divide-y divide-borde text-sm">
          {lista.data.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 sm:px-5">
              <span className="font-medium tabular-nums">
                {g.desde} a {g.hasta}
              </span>
              <span className="text-texto-suave">
                cupos de {g.duracionMinutos} min · {g.profesionales} {g.profesionales === 1 ? 'médico' : 'médicos'}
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
              {(crear.error ?? quitar.error) && <Alert tono="error">{(crear.error ?? quitar.error)!.message}</Alert>}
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
