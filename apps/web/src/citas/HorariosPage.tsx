import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { bloqueoSchema, hoyEnBogota, horarioSchema } from '@rutavital/shared';
import { CalendarOff, Clock3, LoaderCircle, Trash2 } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import type { Profesional } from '../admisiones/admision';
import { Alert, Button, Field, Select } from '../components/ui';
import { api } from '../lib/api';
import { fechaHora } from '../lib/formato';
import { DIAS } from './cita';

const DURACIONES = [10, 15, 20, 30, 40, 60];

interface HorarioVista {
  id: string;
  diaSemana: number;
  horaInicio: string;
  horaFin: string;
  duracionMinutos: number;
  vigenteDesde: string;
  vigenteHasta: string | null;
}

interface BloqueoVista {
  id: string;
  desde: string;
  hasta: string;
  motivo: string;
}

/** A datetime-local value ("2027-02-01T08:00") as an instant in Bogotá (always UTC−5). */
const enBogota = (local: string) => `${local}:00-05:00`;

/** Citas S2: administrators set each professional's weekly schedule (by sede) and blocks. */
export function HorariosPage() {
  const [profesionalId, setProfesionalId] = useState('');
  const profesionales = useQuery({ queryKey: ['profesionales'], queryFn: () => api.get<Profesional[]>('/profesionales') });

  return (
    <section aria-labelledby="horarios-titulo" className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      {/* The sidebar already says where the user is; the title stays for screen readers. */}
      <h1 id="horarios-titulo" className="sr-only">
        Horarios
      </h1>

      <div className="rounded-2xl border border-borde bg-superficie p-4 shadow-sm sm:p-5">
        <Select label="Profesional" value={profesionalId} onChange={(e) => setProfesionalId(e.target.value)}>
          <option value="">{profesionales.isPending ? 'Cargando…' : 'Seleccione…'}</option>
          {profesionales.data?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nombre} · {p.profesion === 'enfermeria' ? 'Enfermería' : 'Medicina'}
            </option>
          ))}
        </Select>
        {profesionales.error && (
          <div className="mt-3">
            <Alert tono="error">{profesionales.error.message}</Alert>
          </div>
        )}
      </div>

      {profesionalId ? (
        <>
          <HorarioSemanal key={`h-${profesionalId}`} profesionalId={profesionalId} />
          <Bloqueos key={`b-${profesionalId}`} profesionalId={profesionalId} />
        </>
      ) : (
        <p className="rounded-2xl border border-dashed border-borde bg-superficie px-6 py-10 text-center text-sm text-texto-suave">
          Elija un profesional para ver y configurar su agenda en esta sede.
        </p>
      )}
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

function HorarioSemanal({ profesionalId }: { profesionalId: string }) {
  const queryClient = useQueryClient();
  const clave = ['horarios', profesionalId];
  const lista = useQuery({ queryKey: clave, queryFn: () => api.get<HorarioVista[]>(`/profesionales/${profesionalId}/horarios`) });
  const [v, setV] = useState({ diaSemana: '1', horaInicio: '08:00', horaFin: '12:00', duracionMinutos: '20', vigenteDesde: hoyEnBogota(), vigenteHasta: '' });
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [confirmando, setConfirmando] = useState<string>();

  const crear = useMutation({
    mutationFn: (body: object) => api.post<HorarioVista>(`/profesionales/${profesionalId}/horarios`, body),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: clave }),
  });
  const quitar = useMutation({
    mutationFn: (id: string) => api.patch(`/horarios/${id}/desactivar`),
    onSuccess: () => {
      setConfirmando(undefined);
      void queryClient.invalidateQueries({ queryKey: clave });
    },
  });

  function enviar(e: FormEvent) {
    e.preventDefault();
    const r = horarioSchema.safeParse({
      diaSemana: Number(v.diaSemana),
      horaInicio: v.horaInicio,
      horaFin: v.horaFin,
      duracionMinutos: Number(v.duracionMinutos),
      vigenteDesde: v.vigenteDesde,
      ...(v.vigenteHasta && { vigenteHasta: v.vigenteHasta }),
    });
    if (!r.success) {
      setErrores(Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrores({});
    crear.mutate(r.data);
  }

  const porDia = DIAS.map((nombre, i) => ({ nombre, horarios: (lista.data ?? []).filter((h) => h.diaSemana === i + 1) })).filter((d) => d.horarios.length > 0);

  return (
    <Tarjeta titulo="Horario semanal" descripcion="Cada franja se divide en cupos de la duración indicada; aplica a esta sede." icono={<Clock3 aria-hidden className="size-4" />}>
      {lista.isPending && (
        <div role="status" className="flex items-center justify-center gap-3 px-4 py-8 text-sm text-texto-suave">
          <LoaderCircle aria-hidden className="size-5 text-primario motion-safe:animate-spin" /> Cargando horario…
        </div>
      )}
      {lista.error && (
        <div className="p-4">
          <Alert tono="error">{lista.error.message}</Alert>
        </div>
      )}
      {lista.data?.length === 0 && <p className="px-4 py-8 text-center text-sm text-texto-suave">Este profesional todavía no tiene horario.</p>}
      {porDia.length > 0 && (
        <ul role="list" className="divide-y divide-borde">
          {porDia.map(({ nombre, horarios }) => (
            <li key={nombre} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:gap-6 sm:px-5">
              <span className="w-28 shrink-0 font-semibold">{nombre}</span>
              <ul role="list" className="flex flex-1 flex-col gap-2">
                {horarios.map((h) => {
                  const rango = `${h.horaInicio} – ${h.horaFin}`;
                  return (
                    <li key={h.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-fondo px-3 py-2 text-sm">
                      <span className="font-medium tabular-nums">
                        {rango} · cupos de {h.duracionMinutos} min
                      </span>
                      <span className="text-texto-suave">
                        desde {h.vigenteDesde}
                        {h.vigenteHasta && ` hasta ${h.vigenteHasta}`}
                      </span>
                      <span className="ml-auto flex items-center gap-2">
                        {confirmando === h.id ? (
                          <>
                            <Button onClick={() => quitar.mutate(h.id)} cargando={quitar.isPending}>
                              Confirmar
                            </Button>
                            <Button variant="fantasma" onClick={() => setConfirmando(undefined)}>
                              Cancelar
                            </Button>
                          </>
                        ) : (
                          <Button variant="fantasma" aria-label={`Quitar horario del ${nombre.toLowerCase()} ${rango}`} onClick={() => setConfirmando(h.id)}>
                            <Trash2 aria-hidden className="size-4" />
                          </Button>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
      )}
      {quitar.error && (
        <div className="px-4 pb-4 sm:px-5">
          <Alert tono="error">{quitar.error.message}</Alert>
        </div>
      )}

      <form onSubmit={enviar} noValidate className="grid gap-4 border-t border-borde bg-fondo px-4 py-4 sm:grid-cols-3 sm:px-5 lg:grid-cols-6">
        <Select label="Día" value={v.diaSemana} onChange={(e) => setV({ ...v, diaSemana: e.target.value })}>
          {DIAS.map((d, i) => (
            <option key={d} value={i + 1}>
              {d}
            </option>
          ))}
        </Select>
        <Field label="Desde" type="time" value={v.horaInicio} onChange={(e) => setV({ ...v, horaInicio: e.target.value })} error={errores.horaInicio} />
        <Field label="Hasta" type="time" value={v.horaFin} onChange={(e) => setV({ ...v, horaFin: e.target.value })} error={errores.horaFin} />
        <Select label="Duración del cupo" value={v.duracionMinutos} onChange={(e) => setV({ ...v, duracionMinutos: e.target.value })}>
          {DURACIONES.map((m) => (
            <option key={m} value={m}>
              {m} min
            </option>
          ))}
        </Select>
        <Field label="Vigente desde" type="date" value={v.vigenteDesde} onChange={(e) => setV({ ...v, vigenteDesde: e.target.value })} error={errores.vigenteDesde} />
        <Field label="Vigente hasta" type="date" value={v.vigenteHasta} onChange={(e) => setV({ ...v, vigenteHasta: e.target.value })} error={errores.vigenteHasta} />
        <div className="flex flex-col gap-3 sm:col-span-3 lg:col-span-6">
          {crear.error && <Alert tono="error">{crear.error.message}</Alert>}
          <div>
            <Button type="submit" cargando={crear.isPending}>
              Agregar horario
            </Button>
          </div>
        </div>
      </form>
    </Tarjeta>
  );
}

function Bloqueos({ profesionalId }: { profesionalId: string }) {
  const queryClient = useQueryClient();
  const clave = ['bloqueos', profesionalId];
  const lista = useQuery({ queryKey: clave, queryFn: () => api.get<BloqueoVista[]>(`/profesionales/${profesionalId}/bloqueos`) });
  const [v, setV] = useState({ desde: '', hasta: '', motivo: '' });
  const [errores, setErrores] = useState<Record<string, string>>({});

  const crear = useMutation({
    mutationFn: (body: object) => api.post(`/profesionales/${profesionalId}/bloqueos`, body),
    onSuccess: () => {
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
    <Tarjeta titulo="Bloqueos" descripcion="Periodos sin atención (vacaciones, reuniones): sus cupos no se ofrecen." icono={<CalendarOff aria-hidden className="size-4" />}>
      {lista.data?.length === 0 && <p className="px-4 py-6 text-center text-sm text-texto-suave">Sin bloqueos.</p>}
      {lista.data && lista.data.length > 0 && (
        <ul role="list" className="divide-y divide-borde text-sm">
          {lista.data.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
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
      <form onSubmit={enviar} noValidate className="grid gap-4 border-t border-borde bg-fondo px-4 py-4 sm:grid-cols-3 sm:px-5">
        <Field label="Desde" type="datetime-local" value={v.desde} onChange={(e) => setV({ ...v, desde: e.target.value })} error={errores.desde} />
        <Field label="Hasta" type="datetime-local" value={v.hasta} onChange={(e) => setV({ ...v, hasta: e.target.value })} error={errores.hasta} />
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
    </Tarjeta>
  );
}
