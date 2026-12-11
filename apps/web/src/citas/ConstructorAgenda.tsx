import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  diaSemanaDe,
  diasDelRango,
  duracionConsultaSchema,
  festivoEn,
  generarAgendaSchema,
  hoyEnBogota,
  planificarMedico,
  type BloqueDia,
  type ModalidadAgenda,
} from '@rutavital/shared';
import { CalendarCog, CalendarX2, Clock, Plus, Stethoscope, Trash2, UserRound, Video } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import type { Profesional } from '../admisiones/admision';
import { useAuth } from '../auth/auth';
import { Buscador } from '../components/Buscador';
import { Dialogo } from '../components/Dialogo';
import { Button, Field, Select } from '../components/ui';
import { api, session } from '../lib/api';
import { notificar } from '../lib/notificar';
import type { HorarioLaboralVista } from './HorarioLaboralPage';

type ProfesionalAgenda = Profesional & { registroRethus?: string };

interface DiaPersonal {
  fecha: string;
  bloques: BloqueDia[];
  duracionMinutos?: number;
}

/** A doctor in this agenda with the adjustments that apply to it only. */
interface MedicoElegido {
  profesional: ProfesionalAgenda;
  duracionMinutos?: number;
  fechasExcluidas: string[];
  dias: DiaPersonal[];
}

interface Calculo {
  id: string | null;
  cupos: number;
  profesionales: number;
  desde: string;
  hasta: string;
  detalle: { profesionalId: string; nombre: string; horario: string | null; cupos: number; sinHorario: boolean; porFecha: { fecha: string; cupos: number }[] }[];
}

const MAX_DIAS = 90;
const RAPIDAS = [15, 20, 30, 45, 60];
const DIA_CORTO = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
const MES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** "2027-01-08" → "vie 8 ene". */
export const etiquetaDia = (d: string) => `${DIA_CORTO[diaSemanaDe(d) - 1]} ${Number(d.slice(8))} ${MES_CORTO[Number(d.slice(5, 7)) - 1]}`;
const masDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const sinTildes = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const tramo = (b: BloqueDia) => `${b.horaInicio}–${b.horaFin}`;

/** The doctor's particular schedule, or else the sede's. */
function horarioDe(profesionalId: string, horarios: HorarioLaboralVista[]) {
  const activos = horarios.filter((h) => h.activo);
  return activos.find((h) => h.profesionalId === profesionalId) ?? activos.find((h) => h.profesionalId === null);
}

/** The period's dates when the range is valid; nothing to show otherwise. */
function fechasDelPeriodo(desde: string, hasta: string) {
  if (!desde || !hasta || hasta < desde) return [];
  const dias = diasDelRango(desde, hasta);
  return dias.length > MAX_DIAS ? [] : dias;
}

/** Citas S10-S12: build an agenda for some doctors and dates, calculate it, then create it. */
export function ConstructorAgenda() {
  const id = useId();
  const queryClient = useQueryClient();
  const { estado } = useAuth();
  const sedes = estado.paso === 'listo' ? estado.sedes.filter((s) => s.permisos.includes('agenda.configurar')) : [];
  const [sede, setSede] = useState(() => session.sede() ?? sedes[0]?.sedeId ?? '');
  const [modalidad, setModalidad] = useState<ModalidadAgenda>('presencial');
  const [desde, setDesde] = useState(() => hoyEnBogota());
  const [hasta, setHasta] = useState(() => masDias(hoyEnBogota(), 6));
  const [duracion, setDuracion] = useState(20);
  /** The user's marks over the automatic ones: true = without slots, false = with slots. */
  const [marcas, setMarcas] = useState<Record<string, boolean>>({});
  const [medicos, setMedicos] = useState<MedicoElegido[]>([]);
  const [texto, setTexto] = useState('');
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [dialogo, setDialogo] = useState<{ tipo: 'duracion' } | { tipo: 'fechas' } | { tipo: 'duracionMedico' | 'personalizar'; profesionalId: string }>();
  const [calculado, setCalculado] = useState<{ clave: string; body: object; resultado: Calculo }>();

  const profesionales = useQuery({
    queryKey: ['profesionales', sede],
    queryFn: () => api.get<ProfesionalAgenda[]>('/profesionales', { sede }),
    enabled: Boolean(sede),
  });
  const horarios = useQuery({
    queryKey: ['horarios-laborales', sede],
    queryFn: () => api.get<HorarioLaboralVista[]>('/horarios-laborales', { sede }),
    enabled: Boolean(sede),
  });
  const listaHorarios = horarios.data ?? [];

  const fechas = fechasDelPeriodo(desde, hasta);
  /** Why a date starts without slots: a holiday, or nobody in the agenda works that weekday. */
  const motivoAutomatico = (d: string) => {
    const festivo = festivoEn(d);
    if (festivo) return `Festivo: ${festivo.nombre}`;
    const aplicables = medicos.length > 0 ? medicos.map((m) => horarioDe(m.profesional.id, listaHorarios)) : [horarioDe('', listaHorarios)];
    const trabaja = aplicables.some((h) => h?.bloques.some((b) => b.diaSemana === diaSemanaDe(d)));
    return trabaja ? undefined : 'Sin horario';
  };
  const sinCupos = fechas.filter((d) => marcas[d] ?? Boolean(motivoAutomatico(d)));

  const body = {
    modalidad,
    desde,
    hasta,
    duracionMinutos: duracion,
    fechasExcluidas: sinCupos,
    medicos: medicos.map((m) => ({
      profesionalId: m.profesional.id,
      ...(m.duracionMinutos !== undefined && { duracionMinutos: m.duracionMinutos }),
      fechasExcluidas: m.fechasExcluidas.filter((d) => fechas.includes(d)),
      dias: m.dias.filter((d) => fechas.includes(d.fecha)),
    })),
  };
  const clave = JSON.stringify(body);
  const vigente = calculado?.clave === clave ? calculado : undefined;

  const calcular = useMutation({
    mutationFn: (b: object) => api.post<Calculo>('/agendas/calcular', b, { sede }),
    onSuccess: (resultado, b) => setCalculado({ clave: JSON.stringify(b), body: b, resultado }),
  });
  const crear = useMutation({
    mutationFn: (b: object) => api.post<Calculo>('/agendas/generar', b, { sede }),
    onSuccess: (g) => {
      setCalculado(undefined);
      void queryClient.invalidateQueries({ queryKey: ['agendas'] });
      notificar.exito(`Se crearon ${g.cupos} cupos`, `${g.profesionales} ${g.profesionales === 1 ? 'médico' : 'médicos'}, del ${etiquetaDia(g.desde)} al ${etiquetaDia(g.hasta)}.`);
    },
  });

  function enviar(e: FormEvent) {
    e.preventDefault();
    const r = generarAgendaSchema.safeParse(body);
    const err: Record<string, string> = {};
    if (!r.success) for (const i of r.error.issues) err[String(i.path[0])] ??= i.message;
    setErrores(err);
    if (r.success) calcular.mutate(r.data);
  }

  const cambiarMedico = (profesionalId: string, cambio: (m: MedicoElegido) => MedicoElegido) =>
    setMedicos((ms) => ms.map((m) => (m.profesional.id === profesionalId ? cambio(m) : m)));

  const elegidos = new Set(medicos.map((m) => m.profesional.id));
  const buscado = sinTildes(texto.trim());
  const opciones = buscado
    ? (profesionales.data ?? []).filter(
        (p) => !elegidos.has(p.id) && [p.nombre, p.especialidad ?? '', p.registroRethus ?? ''].some((c) => sinTildes(c).includes(buscado)),
      )
    : [];
  const medicoDialogo = dialogo && 'profesionalId' in dialogo ? medicos.find((m) => m.profesional.id === dialogo.profesionalId) : undefined;

  return (
    <form aria-labelledby={id} onSubmit={enviar} noValidate className="rv-appear rounded-2xl border border-borde bg-superficie shadow-sm">
      <header className="flex items-start gap-3 border-b border-borde px-4 py-4 sm:px-5">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primario-tenue text-primario">
          <CalendarCog aria-hidden className="size-4" />
        </span>
        <div>
          <h2 id={id} className="text-lg font-semibold tracking-tight">
            Crear agenda
          </h2>
          <p className="mt-1 text-sm text-texto-suave">Los ajustes de esta agenda no cambian el horario laboral configurado.</p>
        </div>
      </header>

      <div className="grid gap-6 px-4 py-5 sm:px-5 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <Select
              label="Sede"
              value={sede}
              onChange={(e) => {
                setSede(e.target.value);
                setMedicos([]);
              }}
            >
              {sedes.map((s) => (
                <option key={s.sedeId} value={s.sedeId}>
                  {s.nombre}
                </option>
              ))}
            </Select>
            <p className="text-xs text-texto-suave">Zona horaria: Bogotá (UTC−5)</p>
          </div>

          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-sm font-medium">Tipo de agenda</legend>
            <div className="grid grid-cols-2 gap-2">
              {(['presencial', 'teleconsulta'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={modalidad === m}
                  onClick={() => setModalidad(m)}
                  className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none ${
                    modalidad === m ? 'border-primario bg-primario text-primario-contraste' : 'border-borde bg-superficie hover:bg-primario-tenue'
                  }`}
                >
                  {m === 'presencial' ? <UserRound aria-hidden className="size-4" /> : <Video aria-hidden className="size-4" />}
                  {m === 'presencial' ? 'Presencial' : 'Teleconsulta'}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-sm font-medium">Periodo de la agenda</legend>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Desde" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} error={errores.desde} />
              <Field label="Hasta" type="date" min={desde} value={hasta} onChange={(e) => setHasta(e.target.value)} error={errores.hasta} />
            </div>
            <p className="text-sm text-texto-suave">
              {fechas.length > 0
                ? `${fechas.length} ${fechas.length === 1 ? 'día' : 'días'} · del ${etiquetaDia(desde)} al ${etiquetaDia(hasta)}`
                : `Elija un periodo de hasta ${MAX_DIAS} días.`}
            </p>
          </fieldset>

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            <Opcion icono={<Clock aria-hidden className="size-4" />} titulo="Duración de cada consulta" valor={`${duracion} min`} onClick={() => setDialogo({ tipo: 'duracion' })} />
            <Opcion
              icono={<CalendarX2 aria-hidden className="size-4" />}
              titulo="Fechas sin cupos"
              valor={`${sinCupos.length} ${sinCupos.length === 1 ? 'fecha' : 'fechas'}`}
              onClick={() => setDialogo({ tipo: 'fechas' })}
              disabled={fechas.length === 0}
            />
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Buscador
            label="Agregar médicos"
            nombreLista="Médicos de la sede"
            texto={texto}
            onTexto={setTexto}
            opciones={opciones}
            clave={(p) => p.id}
            contenido={(p) => (
              <span className="flex flex-col">
                <span className="font-medium">{p.nombre}</span>
                <span className="text-xs text-texto-suave">{[p.especialidad ?? p.profesion, p.registroRethus && `ReTHUS ${p.registroRethus}`].filter(Boolean).join(' · ')}</span>
              </span>
            )}
            onElegir={(p) => {
              setMedicos((ms) => [...ms, { profesional: p, fechasExcluidas: [], dias: [] }]);
              setTexto('');
            }}
            error={errores.medicos}
          />
          <p className="-mt-2 text-xs text-texto-suave">Busque por nombre, especialidad o registro ReTHUS.</p>

          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-medium">Médicos seleccionados {medicos.length > 0 && <span className="text-texto-suave">({medicos.length})</span>}</h3>
            {medicos.length === 0 && (
              <p className="rounded-xl border border-dashed border-borde px-4 py-6 text-center text-sm text-texto-suave">Agregue los médicos que tendrán cupos en esta agenda.</p>
            )}
            {medicos.map((m) => (
              <TarjetaMedico
                key={m.profesional.id}
                medico={m}
                horario={horarioDe(m.profesional.id, listaHorarios)}
                desde={desde}
                hasta={hasta}
                hayFechas={fechas.length > 0}
                duracionGeneral={duracion}
                fechasExcluidas={sinCupos}
                onExcluir={(d) =>
                  cambiarMedico(m.profesional.id, (x) => ({
                    ...x,
                    fechasExcluidas: x.fechasExcluidas.includes(d) ? x.fechasExcluidas.filter((f) => f !== d) : [...x.fechasExcluidas, d].sort(),
                  }))
                }
                onDuracion={() => setDialogo({ tipo: 'duracionMedico', profesionalId: m.profesional.id })}
                onPersonalizar={() => setDialogo({ tipo: 'personalizar', profesionalId: m.profesional.id })}
                onQuitar={() => setMedicos((ms) => ms.filter((x) => x.profesional.id !== m.profesional.id))}
              />
            ))}
          </div>
        </div>
      </div>

      {vigente && (
        <ResultadoCalculo resultado={vigente.resultado} creando={crear.isPending} onCrear={() => crear.mutate(vigente.body)} />
      )}

      <div className="flex flex-wrap items-center gap-3 border-t border-borde px-4 py-4 sm:px-5">
        <Button type="submit" variant={vigente ? 'contorno' : 'primario'} cargando={calcular.isPending}>
          Calcular agenda
        </Button>
        <p className="text-sm text-texto-suave">Calcule para revisar los cupos antes de crearlos.</p>
      </div>

      {dialogo?.tipo === 'duracion' && (
        <DialogoDuracion
          actual={duracion}
          onCerrar={() => setDialogo(undefined)}
          onAplicar={(v) => {
            if (v !== undefined) setDuracion(v);
            setDialogo(undefined);
          }}
        />
      )}
      {dialogo?.tipo === 'duracionMedico' && medicoDialogo && (
        <DialogoDuracion
          actual={medicoDialogo.duracionMinutos}
          general={duracion}
          onCerrar={() => setDialogo(undefined)}
          onAplicar={(v) => {
            cambiarMedico(medicoDialogo.profesional.id, (x) => ({ ...x, duracionMinutos: v }));
            setDialogo(undefined);
          }}
        />
      )}
      {dialogo?.tipo === 'fechas' && (
        <DialogoFechas
          fechas={fechas}
          motivo={motivoAutomatico}
          sinCupos={sinCupos}
          onMarcar={(d, sin) => setMarcas((x) => ({ ...x, [d]: sin }))}
          onCerrar={() => setDialogo(undefined)}
        />
      )}
      {dialogo?.tipo === 'personalizar' && medicoDialogo && (
        <DialogoPersonalizar
          medico={medicoDialogo}
          fechas={fechas}
          bloquesHorario={horarioDe(medicoDialogo.profesional.id, listaHorarios)?.bloques ?? []}
          duracion={medicoDialogo.duracionMinutos ?? duracion}
          onCerrar={() => setDialogo(undefined)}
          onAplicar={(dias) => {
            cambiarMedico(medicoDialogo.profesional.id, (x) => ({ ...x, dias }));
            setDialogo(undefined);
          }}
        />
      )}
    </form>
  );
}

function Opcion({ icono, titulo, valor, onClick, disabled }: { icono: ReactNode; titulo: string; valor: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-14 items-center gap-3 rounded-xl border border-borde px-3 py-2 text-left transition-colors hover:border-primario hover:bg-primario-tenue focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
    >
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primario-tenue text-primario">{icono}</span>
      <span className="flex min-w-0 flex-col">
        <span className="text-xs text-texto-suave">{titulo}:</span>{' '}
        <span className="text-sm font-semibold">{valor}</span>
      </span>
    </button>
  );
}

function TarjetaMedico({
  medico,
  horario,
  desde,
  hasta,
  hayFechas,
  duracionGeneral,
  fechasExcluidas,
  onExcluir,
  onDuracion,
  onPersonalizar,
  onQuitar,
}: {
  medico: MedicoElegido;
  horario?: HorarioLaboralVista;
  desde: string;
  hasta: string;
  hayFechas: boolean;
  duracionGeneral: number;
  fechasExcluidas: string[];
  onExcluir: (fecha: string) => void;
  onDuracion: () => void;
  onPersonalizar: () => void;
  onQuitar: () => void;
}) {
  const id = useId();
  const p = medico.profesional;
  // The doctor's own exclusions stay listed so they can be included again.
  const plan = hayFechas
    ? planificarMedico({
        bloquesHorario: horario?.bloques ?? [],
        desde,
        hasta,
        duracionGeneral,
        fechasExcluidas,
        medico: { duracionMinutos: medico.duracionMinutos, dias: medico.dias },
      })
    : [];
  const etiquetaHorario = !horario ? 'Sin horario laboral' : horario.profesionalId ? `Horario particular: ${horario.nombre}` : 'Horario de sede';

  return (
    <section aria-labelledby={id} className="rounded-xl border border-borde">
      <header className="flex flex-wrap items-start gap-3 px-3 py-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primario-tenue text-primario">
          <Stethoscope aria-hidden className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h4 id={id} className="font-semibold">
            {p.nombre}
          </h4>
          <p className="text-xs text-texto-suave">{[p.especialidad ?? p.profesion, p.registroRethus && `ReTHUS ${p.registroRethus}`].filter(Boolean).join(' · ')}</p>
          <p className={`mt-1 text-xs font-medium ${horario ? 'text-primario' : 'text-advertencia'}`}>{etiquetaHorario}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Button variant="contorno" className="min-h-9 px-3" onClick={onDuracion}>
            <Clock aria-hidden className="size-4" />
            <span>Minutos por consulta: {medico.duracionMinutos !== undefined ? `${medico.duracionMinutos} min` : `General (${duracionGeneral} min)`}</span>
          </Button>
          <Button variant="contorno" className="min-h-9 px-3" onClick={onPersonalizar} disabled={!hayFechas}>
            <CalendarCog aria-hidden className="size-4" />
            Personalizar fechas y horas
          </Button>
          <Button variant="fantasma" className="min-h-9 px-2" aria-label={`Quitar ${p.nombre}`} onClick={onQuitar}>
            <Trash2 aria-hidden className="size-4" />
          </Button>
        </div>
      </header>
      <div className="border-t border-borde px-3 py-3">
        <p className="mb-2 text-xs font-medium text-texto-suave">Fechas y horas en el periodo</p>
        {plan.length === 0 ? (
          <p className="text-sm text-texto-suave">
            {horario ? 'Sin fechas con horario en el periodo.' : 'Personalice fechas y horas para crearle cupos.'}
          </p>
        ) : (
          <ul role="list" className="flex flex-wrap gap-2">
            {plan.map((d) => {
              const excluida = medico.fechasExcluidas.includes(d.fecha);
              const etiqueta = etiquetaDia(d.fecha);
              return (
                <li
                  key={d.fecha}
                  className={`flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs ${excluida ? 'border-dashed border-borde text-texto-suave' : 'border-borde bg-fondo'}`}
                >
                  <span className={`font-semibold ${excluida ? 'line-through' : ''}`}>{etiqueta}</span>
                  {!excluida && (
                    <>
                      {d.bloques.map((b) => (
                        <span key={b.horaInicio} className="tabular-nums">
                          {tramo(b)}
                        </span>
                      ))}
                      <span className="text-texto-suave">{d.duracionMinutos} min</span>
                      {d.personalizado && <span className="rounded-full bg-primario-tenue px-1.5 py-0.5 font-medium text-primario">Personalizado</span>}
                    </>
                  )}
                  <button
                    type="button"
                    aria-label={`${excluida ? 'Incluir' : 'Excluir'} ${etiqueta}`}
                    onClick={() => onExcluir(d.fecha)}
                    className="rounded-md px-1 font-medium text-primario hover:underline focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none"
                  >
                    {excluida ? 'Incluir' : 'Excluir'}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

function ResultadoCalculo({ resultado, creando, onCrear }: { resultado: Calculo; creando: boolean; onCrear: () => void }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="rv-appear mx-4 mb-5 rounded-xl border border-primario/30 bg-primario-tenue/40 sm:mx-5">
      <header className="flex flex-wrap items-center gap-3 px-4 py-3">
        <div className="flex-1">
          <h3 id={id} className="text-sm font-medium">
            Resultado del cálculo
          </h3>
          <p className="text-2xl font-semibold tracking-tight tabular-nums">{`${resultado.cupos} ${resultado.cupos === 1 ? 'cupo' : 'cupos'}`}</p>
          <p className="text-xs text-texto-suave">Se omiten los cupos que ya existen o se cruzan con otros, los bloqueos y las horas pasadas.</p>
        </div>
        <Button onClick={onCrear} cargando={creando} disabled={resultado.cupos === 0}>
          Crear agenda
        </Button>
      </header>
      <ul role="list" className="divide-y divide-borde border-t border-borde text-sm">
        {resultado.detalle.map((d) => (
          <li key={d.profesionalId} className="flex flex-col gap-1 px-4 py-2">
            <div className="flex flex-wrap items-center gap-x-3">
              <span className="font-medium">{d.nombre}</span>
              <span className={d.sinHorario ? 'text-advertencia' : 'text-texto-suave'}>{d.sinHorario ? 'Sin horario laboral' : (d.horario ?? 'Fechas personalizadas')}</span>
              <span className="ml-auto font-semibold tabular-nums">Total: {d.cupos}</span>
            </div>
            {d.porFecha.length > 0 && (
              <p className="text-xs text-texto-suave tabular-nums">{d.porFecha.map((f) => `${etiquetaDia(f.fecha)}: ${f.cupos}`).join(' · ')}</p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Quick or custom minutes; for a doctor, also "use the general length" (undefined). */
function DialogoDuracion({
  actual,
  general,
  onCerrar,
  onAplicar,
}: {
  actual?: number;
  general?: number;
  onCerrar: () => void;
  onAplicar: (minutos: number | undefined) => void;
}) {
  const [elegido, setElegido] = useState<number | undefined>(actual);
  const [texto, setTexto] = useState(actual !== undefined && !RAPIDAS.includes(actual) ? String(actual) : '');
  const [error, setError] = useState<string>();

  function aplicar() {
    if (texto.trim()) {
      const r = duracionConsultaSchema.safeParse(Number(texto));
      if (!r.success) return setError(r.error.issues[0].message);
      return onAplicar(r.data);
    }
    onAplicar(elegido);
  }

  const boton = (activo: boolean) =>
    `min-h-11 rounded-xl border text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none ${
      activo ? 'border-primario bg-primario text-primario-contraste' : 'border-borde bg-superficie hover:bg-primario-tenue'
    }`;

  return (
    <Dialogo
      titulo="Duración de cada consulta"
      descripcion={general !== undefined ? 'Solo para este médico en esta agenda.' : 'Aplica a todos los médicos, salvo a los que tengan una propia.'}
      onCerrar={onCerrar}
      pie={
        <>
          <Button variant="contorno" onClick={onCerrar}>
            Cancelar
          </Button>
          <Button onClick={aplicar}>Aplicar</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {general !== undefined && (
          <button
            type="button"
            aria-pressed={elegido === undefined && !texto}
            onClick={() => {
              setElegido(undefined);
              setTexto('');
              setError(undefined);
            }}
            className={boton(elegido === undefined && !texto)}
          >
            Usar la general ({general} min)
          </button>
        )}
        <div className="grid grid-cols-5 gap-2">
          {RAPIDAS.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={elegido === m && !texto}
              onClick={() => {
                setElegido(m);
                setTexto('');
                setError(undefined);
              }}
              className={boton(elegido === m && !texto)}
            >
              {m} min
            </button>
          ))}
        </div>
        <Field
          label="Minutos personalizados"
          type="number"
          inputMode="numeric"
          min={5}
          max={240}
          step={5}
          value={texto}
          onChange={(e) => {
            setTexto(e.target.value);
            setError(undefined);
          }}
          error={error}
        />
        <p className="-mt-2 text-xs text-texto-suave">Múltiplos de 5, entre 5 y 240 minutos.</p>
      </div>
    </Dialogo>
  );
}

function DialogoFechas({
  fechas,
  motivo,
  sinCupos,
  onMarcar,
  onCerrar,
}: {
  fechas: string[];
  motivo: (fecha: string) => string | undefined;
  sinCupos: string[];
  onMarcar: (fecha: string, sinCupos: boolean) => void;
  onCerrar: () => void;
}) {
  return (
    <Dialogo
      titulo="Fechas sin cupos"
      descripcion="Los días sin horario y los festivos se marcan automáticamente; puedes desmarcarlos directamente."
      onCerrar={onCerrar}
      pie={<Button onClick={onCerrar}>Listo</Button>}
    >
      <ul role="list" className="grid gap-2 sm:grid-cols-2">
        {fechas.map((d) => {
          const razon = motivo(d);
          return (
            <li key={d}>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-borde px-3 py-2 text-sm has-checked:border-primario has-checked:bg-primario-tenue">
                <input type="checkbox" checked={sinCupos.includes(d)} onChange={(e) => onMarcar(d, e.target.checked)} className="size-4 accent-[var(--primario)]" />
                <span className="flex flex-col">
                  <span className="font-medium">{etiquetaDia(d)}</span>
                  {razon && <span className="text-xs text-texto-suave">{razon}</span>}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </Dialogo>
  );
}

interface Borrador {
  bloques: BloqueDia[];
  minutos: string;
}

/** Per-date blocks and minutes for one doctor; nothing changes until "Aplicar a esta agenda". */
function DialogoPersonalizar({
  medico,
  fechas,
  bloquesHorario,
  duracion,
  onCerrar,
  onAplicar,
}: {
  medico: MedicoElegido;
  fechas: string[];
  bloquesHorario: (BloqueDia & { diaSemana: number })[];
  duracion: number;
  onCerrar: () => void;
  onAplicar: (dias: DiaPersonal[]) => void;
}) {
  const [borrador, setBorrador] = useState<Record<string, Borrador>>(() =>
    Object.fromEntries(medico.dias.map((d) => [d.fecha, { bloques: d.bloques, minutos: String(d.duracionMinutos ?? duracion) }])),
  );
  const [fecha, setFecha] = useState(fechas[0]);
  const [errores, setErrores] = useState<Record<string, { bloques?: string; minutos?: string }>>({});

  const delHorario = (d: string) =>
    bloquesHorario
      .filter((b) => b.diaSemana === diaSemanaDe(d))
      .map(({ horaInicio, horaFin }) => ({ horaInicio, horaFin }))
      .sort((a, b) => a.horaInicio.localeCompare(b.horaInicio));
  const actual: Borrador = borrador[fecha] ?? { bloques: delHorario(fecha), minutos: String(duracion) };
  const editar = (cambio: Partial<Borrador>) => {
    setBorrador((b) => ({ ...b, [fecha]: { ...actual, ...cambio } }));
    setErrores((e) => ({ ...e, [fecha]: {} }));
  };
  const restablecerDia = () => {
    setBorrador(({ [fecha]: _, ...resto }) => resto);
    setErrores((e) => ({ ...e, [fecha]: {} }));
  };

  function aplicar() {
    const err: typeof errores = {};
    const dias: DiaPersonal[] = [];
    for (const [d, b] of Object.entries(borrador).sort(([x], [y]) => x.localeCompare(y))) {
      const e: { bloques?: string; minutos?: string } = {};
      if (b.bloques.length === 0) e.bloques = 'Agregue al menos un bloque.';
      else if (b.bloques.some((x) => !x.horaInicio || !x.horaFin || x.horaFin <= x.horaInicio)) e.bloques = 'Cada bloque debe terminar después de empezar.';
      else if (b.bloques.some((x, i) => b.bloques.some((y, j) => i !== j && x.horaInicio < y.horaFin && y.horaInicio < x.horaFin))) e.bloques = 'Los bloques no pueden cruzarse.';
      const minutos = duracionConsultaSchema.safeParse(Number(b.minutos));
      if (!minutos.success) e.minutos = minutos.error.issues[0].message;
      if (e.bloques || e.minutos) err[d] = e;
      else
        dias.push({
          fecha: d,
          bloques: [...b.bloques].sort((x, y) => x.horaInicio.localeCompare(y.horaInicio)),
          ...(minutos.data !== duracion && { duracionMinutos: minutos.data }),
        });
    }
    setErrores(err);
    const primera = Object.keys(err)[0];
    if (primera) return setFecha(primera);
    onAplicar(dias);
  }

  const e = errores[fecha] ?? {};
  return (
    <Dialogo
      titulo="Personalizar fechas y horas"
      descripcion={`${medico.profesional.nombre}. Los cambios se aplican únicamente a las fechas seleccionadas de esta agenda. El horario predeterminado del médico no se modifica.`}
      ancho="max-w-3xl"
      onCerrar={onCerrar}
      pie={
        <>
          <Button variant="fantasma" className="mr-auto" onClick={() => setBorrador({})}>
            Restablecer todo
          </Button>
          <Button variant="contorno" onClick={onCerrar}>
            Cancelar
          </Button>
          <Button onClick={aplicar}>Aplicar a esta agenda</Button>
        </>
      }
    >
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]">
        <div role="group" aria-label="Fechas del periodo" className="grid grid-cols-7 gap-1.5 self-start">
          {DIA_CORTO.map((d) => (
            <span key={d} aria-hidden className="text-center text-xs font-medium text-texto-suave">
              {d}
            </span>
          ))}
          {Array.from({ length: diaSemanaDe(fechas[0]) - 1 }, (_, i) => (
            <span key={`vacio-${i}`} />
          ))}
          {fechas.map((d) => {
            const personalizado = Boolean(borrador[d]);
            const elegido = d === fecha;
            return (
              <button
                key={d}
                type="button"
                aria-pressed={elegido}
                aria-label={etiquetaDia(d)}
                onClick={() => setFecha(d)}
                className={`relative flex min-h-11 flex-col items-center justify-center rounded-lg border text-sm transition-colors focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none ${
                  elegido ? 'border-primario bg-primario text-primario-contraste' : errores[d]?.bloques || errores[d]?.minutos ? 'border-peligro' : 'border-borde hover:bg-primario-tenue'
                }`}
              >
                <span className="font-semibold tabular-nums">{Number(d.slice(8))}</span>
                <span className={`text-[10px] ${elegido ? '' : 'text-texto-suave'}`}>{MES_CORTO[Number(d.slice(5, 7)) - 1]}</span>
                {personalizado && <span aria-hidden className={`absolute top-1 right-1 size-1.5 rounded-full ${elegido ? 'bg-primario-contraste' : 'bg-primario'}`} />}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold">{etiquetaDia(fecha)}</p>
            <Button variant="fantasma" className="min-h-8 px-2" onClick={restablecerDia} disabled={!borrador[fecha]}>
              Restablecer día
            </Button>
          </div>
          <div className="flex flex-col gap-2">
            {actual.bloques.length === 0 && <p className="text-sm text-texto-suave">Sin bloques: no tendrá cupos este día.</p>}
            {actual.bloques.map((b, i) => (
              <div key={i} className="flex items-end gap-2">
                <Field
                  label={`Desde (bloque ${i + 1})`}
                  type="time"
                  value={b.horaInicio}
                  onChange={(ev) => editar({ bloques: actual.bloques.map((x, j) => (j === i ? { ...x, horaInicio: ev.target.value } : x)) })}
                />
                <Field
                  label={`Hasta (bloque ${i + 1})`}
                  type="time"
                  value={b.horaFin}
                  onChange={(ev) => editar({ bloques: actual.bloques.map((x, j) => (j === i ? { ...x, horaFin: ev.target.value } : x)) })}
                />
                <Button variant="fantasma" className="px-2" aria-label={`Quitar bloque ${i + 1}`} onClick={() => editar({ bloques: actual.bloques.filter((_, j) => j !== i) })}>
                  <Trash2 aria-hidden className="size-4" />
                </Button>
              </div>
            ))}
            {e.bloques && <p className="text-sm text-peligro">{e.bloques}</p>}
            <div>
              <Button
                variant="contorno"
                className="min-h-9 px-3"
                disabled={actual.bloques.length >= 12}
                onClick={() => editar({ bloques: [...actual.bloques, { horaInicio: actual.bloques.at(-1)?.horaFin ?? '08:00', horaFin: '' }] })}
              >
                <Plus aria-hidden className="size-4" /> Bloque
              </Button>
            </div>
          </div>
          <Field
            label="Minutos por consulta"
            type="number"
            inputMode="numeric"
            min={5}
            max={240}
            step={5}
            value={actual.minutos}
            onChange={(ev) => editar({ minutos: ev.target.value })}
            error={e.minutos}
          />
        </div>
      </div>
    </Dialogo>
  );
}
