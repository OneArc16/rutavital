import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { editarHorarioLaboralSchema, horarioLaboralSchema } from '@rutavital/shared';
import { Info, LoaderCircle, Pencil, Plus, Power, Trash2 } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import type { Profesional } from '../admisiones/admision';
import { useAuth } from '../auth/auth';
import { Alert, Button, Field, Select } from '../components/ui';
import { api, session } from '../lib/api';
import { DIAS } from './cita';

interface Bloque {
  diaSemana: number;
  horaInicio: string;
  horaFin: string;
}

export interface HorarioLaboralVista {
  id: string;
  sedeId: string;
  profesionalId: string | null;
  profesional: { id: string; profesion: string; nombre: string } | null;
  nombre: string;
  activo: boolean;
  bloques: Bloque[];
}

/** A block in the form, with a stable key for React. */
type BloqueForm = Bloque & { clave: number };

let siguienteClave = 0;
const conClave = (b: Bloque): BloqueForm => ({ ...b, clave: (siguienteClave += 1) });

/** A new schedule starts with the usual weekday shifts; days are edited freely. */
const BLOQUES_INICIALES: Bloque[] = [1, 2, 3, 4, 5].flatMap((d) => [
  { diaSemana: d, horaInicio: '07:00', horaFin: '12:00' },
  { diaSemana: d, horaInicio: '13:00', horaFin: '16:30' },
]);

const rangos = (bloques: Bloque[], dia: number) =>
  bloques
    .filter((b) => b.diaSemana === dia)
    .sort((a, b) => a.horaInicio.localeCompare(b.horaInicio))
    .map((b) => `${b.horaInicio}–${b.horaFin}`)
    .join(' · ');

/** Citas S7: "Agenda médica" › "Horario laboral": sede-wide or particular weekly schedules. */
export function HorarioLaboralPage() {
  const { estado } = useAuth();
  const sedes = estado.paso === 'listo' ? estado.sedes.filter((s) => s.permisos.includes('agenda.configurar')) : [];
  const [sede, setSede] = useState(() => session.sede() ?? sedes[0]?.sedeId ?? '');
  const [editando, setEditando] = useState<HorarioLaboralVista>();

  const horarios = useQuery({
    queryKey: ['horarios-laborales', sede],
    queryFn: () => api.get<HorarioLaboralVista[]>('/horarios-laborales', { sede }),
    enabled: Boolean(sede),
  });

  return (
    <section aria-labelledby="horario-laboral-titulo" className="mx-auto w-full max-w-screen-2xl">
      {/* The sidebar already says where the user is; the title stays for screen readers. */}
      <h1 id="horario-laboral-titulo" className="sr-only">
        Horario laboral
      </h1>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,28rem)_minmax(0,1fr)]">
        <FormularioHorario
          key={editando?.id ?? `nuevo-${sede}`}
          sedes={sedes}
          sede={sede}
          onSede={(s) => {
            setSede(s);
            setEditando(undefined);
          }}
          editando={editando}
          onTerminar={() => setEditando(undefined)}
        />
        <HorariosConfigurados sede={sede} horarios={horarios.data} cargando={horarios.isPending} error={horarios.error} onEditar={setEditando} />
      </div>
    </section>
  );
}

function Tarjeta({ titulo, id, children, como = 'section' }: { titulo: string; id: string; children: ReactNode; como?: 'section' | 'div' }) {
  const Etiqueta = como;
  return (
    <Etiqueta aria-labelledby={como === 'section' ? id : undefined} className="rv-appear rounded-2xl border border-borde bg-superficie shadow-sm">
      <h2 id={id} className="border-b border-borde px-4 py-4 text-lg font-semibold tracking-tight sm:px-5">
        {titulo}
      </h2>
      {children}
    </Etiqueta>
  );
}

function FormularioHorario({
  sedes,
  sede,
  onSede,
  editando,
  onTerminar,
}: {
  sedes: { sedeId: string; nombre: string }[];
  sede: string;
  onSede: (sede: string) => void;
  editando?: HorarioLaboralVista;
  onTerminar: () => void;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const [alcance, setAlcance] = useState<'sede' | 'medico'>(editando?.profesionalId ? 'medico' : 'sede');
  const [profesionalId, setProfesionalId] = useState(editando?.profesionalId ?? '');
  const [nombre, setNombre] = useState(editando?.nombre ?? 'Horario laboral de sede');
  const [bloques, setBloques] = useState<BloqueForm[]>(() => (editando?.bloques ?? BLOQUES_INICIALES).map(conClave));
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [listo, setListo] = useState<string>();

  const profesionales = useQuery({
    queryKey: ['profesionales', sede],
    queryFn: () => api.get<Profesional[]>('/profesionales', { sede }),
    enabled: Boolean(sede) && alcance === 'medico',
  });

  const guardar = useMutation({
    mutationFn: (body: object) =>
      editando ? api.put<HorarioLaboralVista>(`/horarios-laborales/${editando.id}`, body, { sede }) : api.post<HorarioLaboralVista>('/horarios-laborales', body, { sede }),
    onSuccess: (h) => {
      void queryClient.invalidateQueries({ queryKey: ['horarios-laborales', sede] });
      setListo(editando ? `Se guardaron los cambios de «${h.nombre}».` : `Se creó «${h.nombre}».`);
      if (editando) onTerminar();
    },
  });

  function enviar(e: FormEvent) {
    e.preventDefault();
    setListo(undefined);
    const datos = { nombre: nombre.trim(), bloques: bloques.map(({ diaSemana, horaInicio, horaFin }) => ({ diaSemana, horaInicio, horaFin })) };
    const r = editando
      ? editarHorarioLaboralSchema.safeParse(datos)
      : horarioLaboralSchema.safeParse({ ...datos, ...(alcance === 'medico' && profesionalId && { profesionalId }) });
    const err: Record<string, string> = {};
    if (!editando && alcance === 'medico' && !profesionalId) err.profesionalId = 'Elija el médico.';
    if (!r.success) {
      for (const i of r.error.issues) {
        const clave = i.path[0] === 'bloques' && typeof i.path[1] === 'number' ? `bloque-${bloques[i.path[1]].clave}` : String(i.path[0]);
        err[clave] ??= i.path[0] === 'nombre' ? 'Entre 3 y 100 caracteres.' : i.message;
      }
    }
    setErrores(err);
    if (Object.keys(err).length > 0 || !r.success) return;
    guardar.mutate(r.data);
  }

  const cambiar = (clave: number, campo: 'horaInicio' | 'horaFin', valor: string) =>
    setBloques((bs) => bs.map((b) => (b.clave === clave ? { ...b, [campo]: valor } : b)));

  return (
    <form aria-labelledby={id} onSubmit={enviar} noValidate className="rv-appear rounded-2xl border border-borde bg-superficie shadow-sm">
      <h2 id={id} className="border-b border-borde px-4 py-4 text-lg font-semibold tracking-tight sm:px-5">
        {editando ? 'Editar horario laboral' : 'Nuevo horario laboral'}
      </h2>
      <div className="flex flex-col gap-5 px-4 py-5 sm:px-5">
        <Select label="Sede" value={sede} disabled={Boolean(editando)} onChange={(e) => onSede(e.target.value)}>
          {sedes.map((s) => (
            <option key={s.sedeId} value={s.sedeId}>
              {s.nombre}
            </option>
          ))}
        </Select>

        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-sm font-medium">Alcance</legend>
          <div className="grid grid-cols-2 gap-2">
            {(['sede', 'medico'] as const).map((a) => (
              <button
                key={a}
                type="button"
                aria-pressed={alcance === a}
                disabled={Boolean(editando)}
                onClick={() => setAlcance(a)}
                className={`min-h-11 rounded-xl border text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${
                  alcance === a ? 'border-primario bg-primario text-primario-contraste' : 'border-borde bg-superficie hover:bg-primario-tenue'
                }`}
              >
                {a === 'sede' ? 'Toda la sede' : 'Un médico'}
              </button>
            ))}
          </div>
        </fieldset>

        {alcance === 'medico' && (
          <Select label="Médico" value={profesionalId} disabled={Boolean(editando)} onChange={(e) => setProfesionalId(e.target.value)} error={errores.profesionalId}>
            <option value="">{profesionales.isPending ? 'Cargando…' : 'Seleccione…'}</option>
            {(profesionales.data ?? (editando?.profesional ? [editando.profesional] : [])).map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </Select>
        )}

        <Field label="Nombre" value={nombre} maxLength={100} onChange={(e) => setNombre(e.target.value)} error={errores.nombre} />

        <p className="flex gap-2 rounded-xl bg-primario-tenue px-3 py-2 text-sm text-primario">
          <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
          Este horario queda activo hasta que se edite o desactive. Las fechas se eligen al generar la agenda.
        </p>

        <div className="flex flex-col gap-3">
          <p className="text-sm font-medium">Bloques de atención</p>
          {errores.bloques && <p className="text-sm text-peligro">{errores.bloques}</p>}
          {DIAS.map((nombreDia, i) => {
            const dia = i + 1;
            const delDia = bloques.filter((b) => b.diaSemana === dia);
            return (
              <div key={nombreDia} role="group" aria-label={nombreDia} className="rounded-xl border border-borde p-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-semibold">{nombreDia}</span>
                  <Button
                    type="button"
                    variant="contorno"
                    aria-label={`Agregar bloque el ${nombreDia.toLowerCase()}`}
                    onClick={() => setBloques((bs) => [...bs, conClave({ diaSemana: dia, horaInicio: '07:00', horaFin: '12:00' })])}
                  >
                    <Plus aria-hidden className="size-4" /> Bloque
                  </Button>
                </div>
                {delDia.length === 0 && <p className="mt-2 text-sm text-texto-suave">Sin atención.</p>}
                <ul role="list" className="mt-2 flex flex-col gap-2">
                  {delDia.map((b) => (
                    <li key={b.clave} className="flex flex-col gap-1">
                      <div className="flex items-center gap-2">
                        <input
                          type="time"
                          aria-label={`Desde (${nombreDia.toLowerCase()})`}
                          value={b.horaInicio}
                          onChange={(e) => cambiar(b.clave, 'horaInicio', e.target.value)}
                          className="min-h-10 flex-1 rounded-xl border border-borde bg-superficie px-3 text-sm tabular-nums"
                        />
                        <span aria-hidden className="text-texto-suave">
                          –
                        </span>
                        <input
                          type="time"
                          aria-label={`Hasta (${nombreDia.toLowerCase()})`}
                          value={b.horaFin}
                          onChange={(e) => cambiar(b.clave, 'horaFin', e.target.value)}
                          className="min-h-10 flex-1 rounded-xl border border-borde bg-superficie px-3 text-sm tabular-nums"
                        />
                        <Button
                          type="button"
                          variant="fantasma"
                          aria-label={`Quitar bloque ${b.horaInicio}–${b.horaFin} del ${nombreDia.toLowerCase()}`}
                          onClick={() => setBloques((bs) => bs.filter((x) => x.clave !== b.clave))}
                        >
                          <Trash2 aria-hidden className="size-4 text-peligro" />
                        </Button>
                      </div>
                      {errores[`bloque-${b.clave}`] && <p className="text-sm text-peligro">{errores[`bloque-${b.clave}`]}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>

        {guardar.error && <Alert tono="error">{guardar.error.message}</Alert>}
        {listo && <Alert tono="exito">{listo}</Alert>}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" cargando={guardar.isPending}>
            {editando ? 'Guardar cambios' : 'Guardar horario'}
          </Button>
          {editando && (
            <Button type="button" variant="fantasma" onClick={onTerminar}>
              Cancelar
            </Button>
          )}
        </div>
      </div>
    </form>
  );
}

function HorariosConfigurados({
  sede,
  horarios,
  cargando,
  error,
  onEditar,
}: {
  sede: string;
  horarios?: HorarioLaboralVista[];
  cargando: boolean;
  error: Error | null;
  onEditar: (h: HorarioLaboralVista) => void;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const [confirmando, setConfirmando] = useState<string>();
  const desactivar = useMutation({
    mutationFn: (horarioId: string) => api.patch(`/horarios-laborales/${horarioId}/desactivar`, undefined, { sede }),
    onSuccess: () => {
      setConfirmando(undefined);
      void queryClient.invalidateQueries({ queryKey: ['horarios-laborales', sede] });
    },
  });

  return (
    <Tarjeta titulo="Horarios configurados" id={id}>
      <div className="flex flex-col gap-4 p-4 sm:p-5">
        {cargando && (
          <p role="status" className="flex items-center justify-center gap-3 py-8 text-sm text-texto-suave">
            <LoaderCircle aria-hidden className="size-5 text-primario motion-safe:animate-spin" /> Cargando horarios…
          </p>
        )}
        {error && <Alert tono="error">{error.message}</Alert>}
        {horarios?.length === 0 && (
          <p className="rounded-xl border border-dashed border-borde px-6 py-10 text-center text-sm text-texto-suave">Esta sede todavía no tiene horario laboral.</p>
        )}
        {horarios?.map((h) => (
          <article key={h.id} className="rounded-xl border border-borde p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="flex flex-wrap items-center gap-2 font-semibold">
                  {h.nombre}
                  <span className="rounded-full bg-primario-tenue px-2 py-0.5 text-xs font-medium text-primario">{h.profesional ? 'Particular' : 'Sede'}</span>
                </h3>
                <p className="mt-1 text-sm">{h.profesional ? h.profesional.nombre : 'Todos los médicos sin horario particular'}</p>
                <p className="text-xs text-texto-suave">
                  {h.bloques.length} {h.bloques.length === 1 ? 'bloque' : 'bloques'} · hora de Bogotá
                </p>
              </div>
              <div className="flex items-center gap-2">
                {confirmando === h.id ? (
                  <>
                    <Button onClick={() => desactivar.mutate(h.id)} cargando={desactivar.isPending}>
                      Confirmar
                    </Button>
                    <Button variant="fantasma" onClick={() => setConfirmando(undefined)}>
                      Cancelar
                    </Button>
                  </>
                ) : (
                  <>
                    <Button variant="contorno" aria-label={`Editar ${h.nombre}`} onClick={() => onEditar(h)}>
                      <Pencil aria-hidden className="size-4" />
                    </Button>
                    <Button variant="contorno" aria-label={`Desactivar ${h.nombre}`} onClick={() => setConfirmando(h.id)}>
                      <Power aria-hidden className="size-4 text-peligro" />
                    </Button>
                  </>
                )}
              </div>
            </div>
            <dl className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {DIAS.map((nombreDia, i) => {
                const texto = rangos(h.bloques, i + 1);
                return texto ? (
                  <div key={nombreDia} className="rounded-xl bg-fondo px-3 py-2 text-sm">
                    <dt className="font-medium">{nombreDia}</dt>
                    <dd className="text-texto-suave tabular-nums">{texto}</dd>
                  </div>
                ) : null;
              })}
            </dl>
          </article>
        ))}
        {desactivar.error && <Alert tono="error">{desactivar.error.message}</Alert>}
      </div>
    </Tarjeta>
  );
}
