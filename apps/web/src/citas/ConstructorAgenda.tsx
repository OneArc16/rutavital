import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  diaSemanaDe,
  diasDelRango,
  duracionConsultaSchema,
  festivoEn,
  festivosDe,
  generarAgendaSchema,
  hoyEnBogota,
  planificarMedico,
  type BloqueDia,
  type ModalidadAgenda,
} from '@rutavital/shared';
import { Building2, CalendarCheck, CalendarCog, CalendarDays, CalendarX2, Check, ChevronDown, ChevronLeft, ChevronRight, Clock, Plus, RotateCcw, Search, Stethoscope, Timer, Trash2, UserRound, UsersRound, Video } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import type { Profesional } from '../admisiones/admision';
import { useAuth } from '../auth/auth';
import { Buscador } from '../components/Buscador';
import { Dialogo } from '../components/Dialogo';
import { Button, Field } from '../components/ui';
import { api, session } from '../lib/api';
import { horaBogota } from '../lib/formato';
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
  detalle: { profesionalId: string; nombre: string; horario: string | null; cupos: number; sinHorario: boolean; porFecha: { fecha: string; cupos: number; horas?: { inicio: string; fin: string }[] }[] }[];
}

const MAX_DIAS = 90;
const RAPIDAS = [15, 20, 30, 45, 60];
/** Date tiles shown per doctor before "Ver N fechas más". */
const FECHAS_VISIBLES = 6;
const DIA_CORTO = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
const DIA_LARGO = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const MES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** "2027-01-08" → "vie 8 ene". */
const etiquetaDia = (d: string) => `${DIA_CORTO[diaSemanaDe(d) - 1]} ${Number(d.slice(8))} ${MES_CORTO[Number(d.slice(5, 7)) - 1]}`;
const masDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const sumarMes = (mes: string, cantidad: number) => {
  const [anio, numero] = mes.split('-').map(Number);
  return new Date(Date.UTC(anio, numero - 1 + cantidad, 1)).toISOString().slice(0, 7);
};
const fechaDeMes = (mes: string, dia: number) => `${mes}-${String(dia).padStart(2, '0')}`;
const fechaVisible = (fecha: string) => fecha ? `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}/${fecha.slice(0, 4)}` : 'Selecciona una fecha';
const etiquetaMes = (mes: string) => new Intl.DateTimeFormat('es-CO', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${mes}-01T00:00:00Z`));
const MES_LARGO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** "2026-12-10" → "10 de diciembre de 2026". */
const fechaLarga = (d: string) => `${Number(d.slice(8))} de ${MES_LARGO[Number(d.slice(5, 7)) - 1]} de ${d.slice(0, 4)}`;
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
  const [calendarioAbierto, setCalendarioAbierto] = useState(false);
  const [mesVisible, setMesVisible] = useState(() => hoyEnBogota().slice(0, 7));
  const [seleccionandoHasta, setSeleccionandoHasta] = useState(false);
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
      setMedicos([]);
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
  /** Doctors of the sede not in this agenda yet, for "Agregar todos los médicos". */
  const faltantes = (profesionales.data ?? []).filter((p) => !elegidos.has(p.id));
  const buscado = sinTildes(texto.trim());
  const opciones = buscado
    ? (profesionales.data ?? []).filter(
        (p) => !elegidos.has(p.id) && [p.nombre, p.especialidad ?? '', p.registroRethus ?? ''].some((c) => sinTildes(c).includes(buscado)),
      )
    : [];
  const medicoDialogo = dialogo && 'profesionalId' in dialogo ? medicos.find((m) => m.profesional.id === dialogo.profesionalId) : undefined;

  return (
    <form
      aria-labelledby={id}
      onSubmit={enviar}
      noValidate
      className={`rv-appear relative flex flex-col gap-4 ${calendarioAbierto ? 'z-20' : 'z-0'}`}
    >
      <h2 id={id} className="sr-only">
        Crear agenda
      </h2>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl border border-borde bg-primario-tenue/40 px-4 py-4 sm:px-5">
        <div className="flex min-w-0 flex-col gap-2">
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-borde bg-superficie px-2.5 py-1 text-[11px] font-semibold tracking-[0.12em] text-primario uppercase">
            <CalendarDays aria-hidden className="size-3.5" />
            Agenda médica
          </span>
          <div className="flex flex-wrap items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-superficie text-primario shadow-sm">
              <Building2 aria-hidden className="size-4" />
            </span>
            <label htmlFor={`${id}-sede`} className="text-sm font-semibold">
              Sede para la agenda
            </label>
            <select
              id={`${id}-sede`}
              value={sede}
              onChange={(e) => {
                setSede(e.target.value);
                setMedicos([]);
              }}
              className="min-h-10 min-w-56 rounded-control border border-borde bg-superficie px-3 text-sm font-semibold text-texto"
            >
              {sedes.map((s) => (
                <option key={s.sedeId} value={s.sedeId}>
                  {s.nombre}
                </option>
              ))}
            </select>
          </div>
        </div>
        <span className="ml-auto inline-flex items-center gap-2 rounded-xl border border-borde bg-superficie px-3 py-2 text-xs text-texto-suave">
          <Clock aria-hidden className="size-4 text-primario" />
          Zona horaria: Bogotá (UTC−5)
        </span>
      </div>

      <div role="group" aria-labelledby={`${id}-tipo`} className="flex flex-wrap items-center gap-3 rounded-2xl border border-borde bg-superficie px-4 py-3 sm:px-5">
        <span id={`${id}-tipo`} className="text-sm font-semibold">
          Tipo de agenda
        </span>
        <div className="inline-flex gap-1 rounded-lg border border-borde bg-fondo p-1">
          {(['presencial', 'teleconsulta'] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={modalidad === m}
              onClick={() => setModalidad(m)}
              className={`inline-flex min-h-8 items-center justify-center gap-2 rounded-md px-3 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none ${
                modalidad === m ? 'bg-superficie text-primario shadow-sm' : 'text-texto-suave hover:bg-superficie'
              }`}
            >
              {m === 'presencial' ? <UserRound aria-hidden className="size-4" /> : <Video aria-hidden className="size-4" />}
              {m === 'presencial' ? 'Presencial' : 'Teleconsulta'}
            </button>
          ))}
        </div>
      </div>

      <div className="grid rounded-2xl border border-borde bg-superficie lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <section aria-labelledby={`${id}-medicos`} className="min-w-0 border-b border-borde p-4 sm:p-5 lg:border-r lg:border-b-0">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 id={`${id}-medicos`} className="text-base font-semibold">
                Agregar médicos
              </h3>
              <p className="mt-1 text-sm text-texto-suave">Busca por nombre, registro ReTHUS o especialidad.</p>
            </div>
            <button
              type="button"
              aria-label="Agregar todos los médicos"
              title="Agregar todos los médicos"
              disabled={faltantes.length === 0}
              onClick={() => setMedicos((ms) => [...ms, ...faltantes.map((p) => ({ profesional: p, fechasExcluidas: [], dias: [] }))])}
              className="grid size-11 shrink-0 place-items-center rounded-full border border-borde text-primario transition-colors hover:border-primario hover:bg-primario-tenue focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
            >
              <UsersRound aria-hidden className="size-4" />
            </button>
          </div>
          <div className="mt-3">
            <Buscador
              label="Buscar médicos"
              nombreLista="Médicos de la sede"
              placeholder="Escribe nombre, ReTHUS o especialidad"
              icono={<Search className="size-4" />}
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
          </div>
        </section>

        <section aria-labelledby={`${id}-periodo`} className="min-w-0 border-b border-borde p-4 sm:p-5 lg:border-r lg:border-b-0">
          <h3 id={`${id}-periodo`} className="text-base font-semibold">
            Periodo de la agenda
          </h3>
          <p className="mt-1 text-sm text-texto-suave">Selecciona un rango inclusivo de hasta {MAX_DIAS} días.</p>
          <div className="relative mt-3">
            <p className="mb-1.5 text-sm font-medium">Rango de fechas</p>
            <button
              type="button"
              aria-label="Abrir calendario del periodo"
              aria-describedby={`${id}-rango-ayuda`}
              title="Abrir calendario del periodo"
              aria-expanded={calendarioAbierto}
              onClick={() => {
                setMesVisible(desde.slice(0, 7) || hoyEnBogota().slice(0, 7));
                setSeleccionandoHasta(false);
                setCalendarioAbierto((abierto) => !abierto);
              }}
              className="flex min-h-10 w-full min-w-0 items-center gap-3 rounded-control border border-borde bg-superficie px-3 text-left text-sm tabular-nums text-texto hover:bg-primario-tenue/30 focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none"
            >
              <span>{fechaVisible(desde)}</span>
              <span aria-hidden className="h-4 w-px bg-borde" />
              <span className="min-w-0 flex-1 truncate">{fechaVisible(hasta)}</span>
              <CalendarDays aria-hidden className="size-4 shrink-0 text-texto-suave" />
            </button>
            {errores.desde && <p role="alert" className="mt-1 text-xs text-peligro">{errores.desde}</p>}
            {errores.hasta && <p role="alert" className="mt-1 text-xs text-peligro">{errores.hasta}</p>}
            {calendarioAbierto && (
              <CalendarioRango
                mes={mesVisible}
                desde={desde}
                hasta={hasta}
                seleccionandoHasta={seleccionandoHasta}
                onMes={setMesVisible}
                onSeleccionandoHasta={setSeleccionandoHasta}
                onDesde={setDesde}
                onHasta={setHasta}
                onCerrar={() => setCalendarioAbierto(false)}
              />
            )}
          </div>
          <p id={`${id}-rango-ayuda`} className="mt-3 flex items-center gap-2 rounded-lg bg-fondo px-3 py-2 text-sm text-texto-suave">
            <CalendarDays aria-hidden className="size-4 shrink-0 text-primario" />
            {fechas.length > 0
              ? `Del ${fechaLarga(desde)} al ${fechaLarga(hasta)} · ${fechas.length} ${fechas.length === 1 ? 'día' : 'días'}`
              : `Elija un periodo de hasta ${MAX_DIAS} días.`}
          </p>
        </section>

        <div className="flex flex-row flex-wrap gap-3 p-4 sm:p-5 lg:flex-col">
          <Opcion
            icono={<CalendarX2 aria-hidden className="size-4" />}
            etiqueta={`Fechas sin cupos: ${sinCupos.length} ${sinCupos.length === 1 ? 'marcada' : 'marcadas'}`}
            valor={`${sinCupos.length} ${sinCupos.length === 1 ? 'marcada' : 'marcadas'}`}
            onClick={() => setDialogo({ tipo: 'fechas' })}
            disabled={fechas.length === 0}
          />
          <Opcion
            icono={<Clock aria-hidden className="size-4" />}
            etiqueta={`Duración de cada consulta: ${duracion} min`}
            valor={`${duracion} min`}
            onClick={() => setDialogo({ tipo: 'duracion' })}
          />
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-semibold">Médicos seleccionados</h3>
          <span className="inline-flex items-center gap-2 rounded-full border border-borde bg-primario-tenue/60 px-3 py-1.5 text-sm font-semibold text-primario">
            <UsersRound aria-hidden className="size-4" />
            {medicos.length} {medicos.length === 1 ? 'médico' : 'médicos'}
          </span>
        </div>
        {medicos.length === 0 && (
          <p className="rounded-2xl border border-dashed border-borde bg-superficie px-4 py-6 text-center text-sm text-texto-suave">Agregue los médicos que tendrán cupos en esta agenda.</p>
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

      {vigente && <ResultadoCalculo resultado={vigente.resultado} creando={crear.isPending} onCrear={() => crear.mutate(vigente.body)} />}

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-borde bg-superficie px-4 py-3 sm:px-5">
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
          fechasSinCupos={sinCupos}
          nombreHorario={horarioDe(medicoDialogo.profesional.id, listaHorarios)?.nombre}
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

/** Round icon button with its current value beside it; the label carries the full meaning. */
function Opcion({ icono, etiqueta, valor, onClick, disabled }: { icono: ReactNode; etiqueta: string; valor: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-label={etiqueta}
      title={etiqueta}
      onClick={onClick}
      disabled={disabled}
      className="group flex items-center gap-3 rounded-full pr-2 text-left text-xs text-texto-suave transition-colors hover:text-primario focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
    >
      <span className="grid size-11 shrink-0 place-items-center rounded-full border border-borde bg-superficie text-primario transition-colors group-hover:border-primario group-hover:bg-primario-tenue">
        {icono}
      </span>
      <span className="whitespace-nowrap">{valor}</span>
    </button>
  );
}

function CalendarioRango({
  mes,
  desde,
  hasta,
  seleccionandoHasta,
  onMes,
  onSeleccionandoHasta,
  onDesde,
  onHasta,
  onCerrar,
}: {
  mes: string;
  desde: string;
  hasta: string;
  seleccionandoHasta: boolean;
  onMes: (mes: string) => void;
  onSeleccionandoHasta: (seleccionando: boolean) => void;
  onDesde: (fecha: string) => void;
  onHasta: (fecha: string) => void;
  onCerrar: () => void;
}) {
  const segundoMes = sumarMes(mes, 1);
  const festivos = [...new Set([mes.slice(0, 4), segundoMes.slice(0, 4)])]
    .flatMap((anio) => festivosDe(Number(anio)))
    .filter((f) => f.fecha.slice(0, 7) === mes || f.fecha.slice(0, 7) === segundoMes);

  function seleccionar(fecha: string) {
    if (!seleccionandoHasta) {
      onDesde(fecha);
      onHasta('');
      onSeleccionandoHasta(true);
      return;
    }
    if (fecha < desde) {
      onDesde(fecha);
      onHasta('');
      return;
    }
    onHasta(fecha);
    onSeleccionandoHasta(false);
    onCerrar();
  }

  return (
    <div role="group" aria-label="Calendario del periodo" onKeyDown={(e) => { if (e.key === 'Escape') onCerrar(); }} className="@container absolute left-0 right-0 top-full z-30 mt-2 max-h-[70vh] overflow-y-auto rounded-2xl border border-borde bg-superficie p-4 shadow-xl sm:p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-sm font-medium">{seleccionandoHasta ? 'Selecciona la fecha final' : 'Selecciona la fecha inicial'}</p>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Mes anterior"
            onClick={() => onMes(sumarMes(mes, -1))}
            className="grid size-9 place-items-center rounded-full border border-borde text-texto-suave hover:bg-primario-tenue focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none"
          >
            <ChevronLeft aria-hidden className="size-4" />
          </button>
          <button
            type="button"
            aria-label="Mes siguiente"
            onClick={() => onMes(sumarMes(mes, 1))}
            className="grid size-9 place-items-center rounded-full border border-borde text-texto-suave hover:bg-primario-tenue focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none"
          >
            <ChevronRight aria-hidden className="size-4" />
          </button>
        </div>
      </div>

      <div className="grid gap-5 @min-[36rem]:grid-cols-2">
        {[mes, segundoMes].map((mesActual) => {
          const [anio, numero] = mesActual.split('-').map(Number);
          const dias = new Date(Date.UTC(anio, numero, 0)).getUTCDate();
          const espacios = (new Date(Date.UTC(anio, numero - 1, 1)).getUTCDay() + 6) % 7;
          return (
            <section key={mesActual} aria-label={etiquetaMes(mesActual)}>
              <h3 className="mb-3 text-center text-sm font-semibold capitalize">{etiquetaMes(mesActual)}</h3>
              <div className="mb-1 grid grid-cols-7 text-center text-[11px] font-medium text-texto-suave">
                {DIA_LARGO.map((dia) => <span key={dia}>{dia}</span>)}
              </div>
              <div className="grid grid-cols-7 gap-y-1">
                {Array.from({ length: espacios }, (_, i) => <span key={`vacio-${i}`} aria-hidden className="size-9" />)}
                {Array.from({ length: dias }, (_, i) => {
                  const fecha = fechaDeMes(mesActual, i + 1);
                  const festivo = festivoEn(fecha);
                  const finDeSemana = diaSemanaDe(fecha) > 5;
                  const seleccionado = fecha === desde || fecha === hasta;
                  const enRango = Boolean(desde && hasta && fecha > desde && fecha < hasta);
                  return (
                    <button
                      key={fecha}
                      type="button"
                      aria-label={`${i + 1}${festivo ? `, ${festivo.nombre}` : finDeSemana ? ', fin de semana' : ''}`}
                      aria-pressed={seleccionado}
                      title={festivo?.nombre ?? (finDeSemana ? 'Fin de semana' : undefined)}
                      onClick={() => seleccionar(fecha)}
                      className={`relative mx-auto grid size-9 place-items-center rounded-full text-xs transition-colors focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none ${
                        seleccionado
                          ? 'bg-primario font-semibold text-primario-contraste'
                          : festivo
                            ? 'border border-amber-400 bg-amber-50 font-medium text-amber-800 hover:bg-amber-100'
                            : finDeSemana
                              ? 'border border-dashed border-peligro/50 text-peligro hover:bg-peligro/10'
                              : enRango
                                ? 'rounded-lg bg-primario-tenue text-primario'
                                : 'text-texto hover:bg-fondo'
                      }`}
                    >
                      {i + 1}
                      {festivo && !seleccionado && <span aria-hidden className="absolute bottom-1 size-1 rounded-full bg-amber-500" />}
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      <div className="mt-4 border-t border-borde pt-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-texto-suave">
          <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-full bg-primario" /> Rango seleccionado</span>
          <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-full bg-amber-400" /> Festivo</span>
          <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-full border border-dashed border-peligro" /> Fin de semana</span>
        </div>
        {festivos.length > 0 && (
          <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-amber-950">
            <p className="text-xs font-semibold">Festivos visibles</p>
            <p className="mt-1 text-xs leading-5">
              {festivos.map((f) => `${etiquetaDia(f.fecha)} · ${f.nombre}`).join('  ·  ')}
            </p>
          </div>
        )}
      </div>
    </div>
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

  const [verTodas, setVerTodas] = useState(false);
  const ocultas = verTodas ? 0 : Math.max(0, plan.length - FECHAS_VISIBLES);
  const activas = plan.filter((d) => !medico.fechasExcluidas.includes(d.fecha)).length;
  const datos = [p.registroRethus, p.especialidad ?? p.profesion].filter(Boolean).join(' · ');
  /** Highlighted with a check when this agenda changes it for the doctor. */
  const icono = (ajustado: boolean) =>
    `relative grid size-10 shrink-0 place-items-center rounded-full border text-primario transition-colors hover:bg-primario-tenue focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${
      ajustado ? 'border-primario/50 bg-primario-tenue shadow-[0_0_0_3px] shadow-primario/10' : 'border-borde bg-superficie'
    }`;
  const marca = (
    <span title="Ajustado para esta agenda" className="absolute -top-1 -right-1 grid size-4 place-items-center rounded-full bg-primario text-primario-contraste ring-2 ring-superficie">
      <Check aria-hidden className="size-2.5" strokeWidth={3.5} />
    </span>
  );
  const personalizado = medico.dias.length > 0;
  const duracionPropia = medico.duracionMinutos !== undefined;

  return (
    <section
      aria-labelledby={id}
      className="grid items-start gap-4 rounded-2xl border border-borde bg-superficie p-4 shadow-sm lg:grid-cols-[minmax(13rem,0.8fr)_minmax(0,3fr)_auto]"
    >
      <div className="flex min-w-0 items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primario-tenue text-primario">
          <Stethoscope aria-hidden className="size-4" />
        </span>
        <div className="min-w-0">
          <h4 id={id} className="font-semibold uppercase">
            {p.nombre}
          </h4>
          {datos && <p className="mt-0.5 text-sm text-texto-suave uppercase">{datos}</p>}
          <p className={`mt-1 flex items-center gap-1.5 text-xs ${horario ? 'text-texto-suave' : 'font-medium text-advertencia'}`}>
            <Clock aria-hidden className="size-3.5 shrink-0" />
            {!horario ? 'Sin horario laboral' : horario.profesionalId ? `Horario particular: ${horario.nombre}` : 'Horario de sede'}
          </p>
        </div>
      </div>

      <div className="min-w-0 rounded-xl border border-borde bg-fondo/40 p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-xs font-semibold">
            <CalendarCog aria-hidden className="size-4 text-primario" />
            Fechas y horas en el periodo
          </p>
          {plan.length > 0 && (
            <span className="rounded-full border border-borde bg-superficie px-2.5 py-0.5 text-xs text-texto-suave">
              {activas} {activas === 1 ? 'fecha activa' : 'fechas activas'}
            </span>
          )}
        </div>
        {plan.length === 0 ? (
          <p className="text-sm text-texto-suave">{horario ? 'Sin fechas con horario en el periodo.' : 'Personalice fechas y horas para crearle cupos.'}</p>
        ) : (
          <>
          <ul role="list" className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-2">
            {plan.slice(0, plan.length - ocultas).map((d) => {
              const excluida = medico.fechasExcluidas.includes(d.fecha);
              const etiqueta = etiquetaDia(d.fecha);
              return (
                <li
                  key={d.fecha}
                  className={`flex items-start gap-2 rounded-lg border p-2.5 text-xs ${excluida ? 'border-peligro/30 bg-peligro/5' : 'border-borde bg-superficie'}`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className={`font-semibold capitalize ${excluida ? 'text-peligro' : ''}`}>{etiqueta}</span>
                      {excluida && (
                        <span className="flex items-center gap-1 text-peligro">
                          <CalendarX2 aria-hidden className="size-3.5" />
                          Excluida
                        </span>
                      )}
                      {!excluida && d.personalizado && (
                        <span title={`${d.duracionMinutos} min por consulta`} className="rounded-full bg-primario-tenue px-1.5 py-0.5 font-medium text-primario">
                          Personalizado
                        </span>
                      )}
                    </p>
                    <p className={`mt-1 flex items-start gap-1.5 tabular-nums ${excluida ? 'text-peligro/80 line-through' : 'text-texto'}`}>
                      <Clock aria-hidden className={`mt-px size-3.5 shrink-0 ${excluida ? '' : 'text-primario'}`} />
                      <span>
                        {d.bloques.map((b, i) => (
                          <span key={b.horaInicio}>
                            {i > 0 && <span aria-hidden> · </span>}
                            <span>{tramo(b)}</span>
                          </span>
                        ))}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`${excluida ? 'Incluir' : 'Excluir'} ${etiqueta}`}
                    title={excluida ? 'Incluir fecha' : 'Excluir fecha'}
                    onClick={() => onExcluir(d.fecha)}
                    className={`grid size-8 shrink-0 place-items-center rounded-lg transition-colors focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none ${
                      excluida ? 'text-primario hover:bg-primario-tenue' : 'text-peligro hover:bg-peligro/10'
                    }`}
                  >
                    {excluida ? <CalendarCheck aria-hidden className="size-4" /> : <CalendarX2 aria-hidden className="size-4" />}
                  </button>
                </li>
              );
            })}
          </ul>
          {plan.length > FECHAS_VISIBLES && (
            <button
              type="button"
              aria-expanded={verTodas}
              onClick={() => setVerTodas((v) => !v)}
              className="mt-2 inline-flex items-center gap-1 rounded-md px-1 text-xs font-semibold text-primario hover:underline focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none"
            >
              {verTodas ? 'Ver menos' : `Ver ${ocultas} ${ocultas === 1 ? 'fecha más' : 'fechas más'}`}
              <ChevronDown aria-hidden className={`size-3.5 transition-transform ${verTodas ? 'rotate-180' : ''}`} />
            </button>
          )}
          </>
        )}
      </div>

      <div className="flex items-center gap-2 lg:pt-1">
        <button type="button" className={icono(personalizado)} aria-label="Personalizar fechas y horas" title="Personalizar fechas y horas" onClick={onPersonalizar} disabled={!hayFechas}>
          <CalendarCog aria-hidden className="size-4" />
          {personalizado && marca}
        </button>
        <button
          type="button"
          className={icono(duracionPropia)}
          aria-label={`Minutos por consulta: ${medico.duracionMinutos !== undefined ? `${medico.duracionMinutos} min` : `General (${duracionGeneral} min)`}`}
          title={`Minutos por consulta: ${medico.duracionMinutos ?? duracionGeneral} min`}
          onClick={onDuracion}
        >
          <Timer aria-hidden className="size-4" />
          {duracionPropia && marca}
        </button>
        <button
          type="button"
          aria-label={`Quitar ${p.nombre}`}
          title="Quitar médico"
          onClick={onQuitar}
          className="grid size-10 shrink-0 place-items-center rounded-full text-peligro transition-colors hover:bg-peligro/10 focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none"
        >
          <Trash2 aria-hidden className="size-4" />
        </button>
      </div>
    </section>
  );
}

function ResultadoCalculo({ resultado, creando, onCrear }: { resultado: Calculo; creando: boolean; onCrear: () => void }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="rv-appear rounded-2xl border border-borde bg-superficie shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-borde p-4 sm:p-5">
        <div className="min-w-0">
          <h3 id={id} className="flex items-center gap-2 text-sm font-semibold text-primario">
            <CalendarCheck aria-hidden className="size-4" /> Resultado del cálculo
          </h3>
          <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{`${resultado.cupos} ${resultado.cupos === 1 ? 'cupo' : 'cupos'}`}</p>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-texto-suave">Se omiten los cupos que ya existen o se cruzan con otros del médico (presenciales o de teleconsulta), los bloqueos y las horas pasadas.</p>
        </div>
        <Button type="button" onClick={onCrear} cargando={creando} disabled={resultado.cupos === 0}>
          Crear agenda
        </Button>
      </header>
      <ul role="list" className="grid gap-3 p-4 md:grid-cols-2 sm:p-5">
        {resultado.detalle.map((d) => (
          <li key={d.profesionalId} className="min-w-0">
            <details className="group h-full rounded-xl border border-borde bg-fondo/40 open:bg-superficie">
              <summary className="flex cursor-pointer list-none items-center gap-3 p-4 focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primario-tenue text-primario"><Stethoscope aria-hidden className="size-4" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{d.nombre}</span>
                  <span className={`mt-0.5 block truncate text-xs ${d.sinHorario ? 'text-advertencia' : 'text-texto-suave'}`}>
                    {d.sinHorario ? 'Sin horario laboral' : (d.horario ?? 'Fechas personalizadas')}
                  </span>
                  <span className="mt-1 block text-xs text-texto-suave">{d.porFecha.length} {d.porFecha.length === 1 ? 'fecha' : 'fechas'} con cupos</span>
                </span>
                <span className="text-right">
                  <span className="block text-xl font-semibold tabular-nums">{d.cupos}</span>
                  <span className="block text-xs text-texto-suave">{d.cupos === 1 ? 'cupo' : 'cupos'}</span>
                </span>
                <ChevronDown aria-hidden className="size-4 shrink-0 text-texto-suave transition-transform group-open:rotate-180" />
              </summary>
              <div className="border-t border-borde p-4">
                <p className="mb-2 text-xs font-semibold text-texto-suave">Cupos por fecha</p>
                {d.porFecha.length === 0 ? (
                  <p className="text-sm text-texto-suave">Sin cupos disponibles en este periodo.</p>
                ) : (
                  <ul role="list" className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-2">
                    {d.porFecha.map((f) => (
                      <li key={f.fecha} className="min-w-0">
                        <details className="group/fecha rounded-lg border border-borde bg-superficie open:border-primario/50">
                          <summary className="flex cursor-pointer list-none items-start justify-between gap-2 rounded-lg px-3 py-2 text-xs hover:bg-primario-tenue/40 focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                            <span>
                              <span className="block font-medium capitalize">{etiquetaDia(f.fecha)}</span>
                              <span className="mt-1 block font-semibold tabular-nums text-primario">{f.cupos} {f.cupos === 1 ? 'cupo' : 'cupos'}</span>
                            </span>
                            <ChevronDown aria-hidden className="mt-1 size-3.5 shrink-0 text-texto-suave transition-transform group-open/fecha:rotate-180" />
                          </summary>
                          <div className="border-t border-borde px-2 py-2">
                            {!f.horas?.length ? (
                              <p className="px-1 text-xs text-texto-suave">{f.horas ? 'Sin horarios disponibles.' : 'Detalle de horarios no disponible.'}</p>
                            ) : (
                              <ul aria-label={`Horarios del ${etiquetaDia(f.fecha)}`} className="grid max-h-40 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
                                {f.horas.map((h) => (
                                  <li key={h.inicio} className="rounded-md bg-primario-tenue/50 px-2 py-1.5 text-center text-xs font-medium tabular-nums text-texto">
                                    {horaBogota(h.inicio)}–{horaBogota(h.fin)}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </details>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </details>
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
  fechasSinCupos,
  nombreHorario,
  bloquesHorario,
  duracion,
  onCerrar,
  onAplicar,
}: {
  medico: MedicoElegido;
  fechas: string[];
  /** Dates without slots for every doctor of this agenda. */
  fechasSinCupos: string[];
  nombreHorario?: string;
  bloquesHorario: (BloqueDia & { diaSemana: number })[];
  duracion: number;
  onCerrar: () => void;
  onAplicar: (dias: DiaPersonal[]) => void;
}) {
  const [borrador, setBorrador] = useState<Record<string, Borrador>>(() =>
    Object.fromEntries(medico.dias.map((d) => [d.fecha, { bloques: d.bloques, minutos: String(d.duracionMinutos ?? duracion) }])),
  );
  const [fecha, setFecha] = useState(fechas[0]);
  const [mes, setMes] = useState(fechas[0].slice(0, 7));
  const [errores, setErrores] = useState<Record<string, { bloques?: string; minutos?: string }>>({});
  const meses = [...new Set(fechas.map((d) => d.slice(0, 7)))];

  const delHorario = (d: string) =>
    bloquesHorario
      .filter((b) => b.diaSemana === diaSemanaDe(d))
      .map(({ horaInicio, horaFin }) => ({ horaInicio, horaFin }))
      .sort((a, b) => a.horaInicio.localeCompare(b.horaInicio));
  const excluida = (d: string) => fechasSinCupos.includes(d) || medico.fechasExcluidas.includes(d);
  const actual: Borrador = borrador[fecha] ?? { bloques: delHorario(fecha), minutos: String(duracion) };
  const editar = (cambio: Partial<Borrador>) => {
    setBorrador((b) => ({ ...b, [fecha]: { ...actual, ...cambio } }));
    setErrores((e) => ({ ...e, [fecha]: {} }));
  };
  const restablecerDia = () => {
    setBorrador((b) => Object.fromEntries(Object.entries(b).filter(([d]) => d !== fecha)));
    setErrores((e) => ({ ...e, [fecha]: {} }));
  };
  const elegir = (d: string) => {
    setFecha(d);
    setMes(d.slice(0, 7));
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
    if (primera) return elegir(primera);
    onAplicar(dias);
  }

  const modificadas = Object.keys(borrador).length;
  const e = errores[fecha] ?? {};
  const [anio, numeroMes] = mes.split('-').map(Number);
  const diasDelMes = new Date(Date.UTC(anio, numeroMes, 0)).getUTCDate();
  const vacios = diaSemanaDe(`${mes}-01`) - 1;
  const posicion = meses.indexOf(mes);
  const navegar = 'grid size-9 place-items-center rounded-xl border border-borde bg-superficie text-texto-suave transition-colors hover:bg-primario-tenue hover:text-primario focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40';

  return (
    <Dialogo
      titulo="Personalizar fechas y horas"
      icono={<CalendarCog className="size-5" />}
      descripcion={`Ajusta días específicos de ${medico.profesional.nombre} únicamente para esta agenda.`}
      ancho="max-w-5xl"
      onCerrar={onCerrar}
      pie={
        <>
          <div className="mr-auto flex items-center gap-3">
            <Button variant="fantasma" className="text-texto-suave" onClick={() => setBorrador({})} disabled={modificadas === 0}>
              <RotateCcw aria-hidden className="size-4" />
              Restablecer todo
            </Button>
            <span className="rounded-full border border-borde px-2.5 py-1 text-xs text-texto-suave">
              {modificadas} {modificadas === 1 ? 'fecha modificada' : 'fechas modificadas'}
            </span>
          </div>
          <Button onClick={aplicar}>Aplicar a esta agenda</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 py-1">
        <p className="rounded-xl border border-primario/20 bg-primario-tenue/50 px-4 py-3 text-sm">
          Los cambios se aplican únicamente a las fechas seleccionadas de esta agenda. El horario predeterminado
          {nombreHorario ? ` “${nombreHorario}”` : ''} no se modifica.
        </p>

        <div className="grid items-start gap-4 md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
          <section className="rounded-2xl border border-borde bg-fondo/40 p-4">
            <h3 className="font-semibold">Selecciona una fecha</h3>
            <p className="mt-1 text-xs text-texto-suave">Revisa festivos y personaliza las horas del día.</p>
            <div className="mt-4 flex items-center justify-between gap-2">
              <button type="button" aria-label="Mes anterior" className={navegar} disabled={posicion <= 0} onClick={() => setMes(meses[posicion - 1])}>
                <ChevronLeft aria-hidden className="size-4" />
              </button>
              <p className="font-semibold">
                {MES_LARGO[numeroMes - 1].replace(/^./, (c) => c.toUpperCase())} de {anio}
              </p>
              <button type="button" aria-label="Mes siguiente" className={navegar} disabled={posicion >= meses.length - 1} onClick={() => setMes(meses[posicion + 1])}>
                <ChevronRight aria-hidden className="size-4" />
              </button>
            </div>
            <div role="group" aria-label="Fechas del periodo" className="mt-3 grid grid-cols-7 gap-y-1.5 text-center text-sm">
              {DIA_CORTO.map((d) => (
                <span key={d} aria-hidden className="pb-1 text-xs font-medium text-texto-suave capitalize">
                  {d}
                </span>
              ))}
              {Array.from({ length: vacios }, (_, i) => (
                <span key={`vacio-${i}`} />
              ))}
              {Array.from({ length: diasDelMes }, (_, i) => {
                const d = `${mes}-${String(i + 1).padStart(2, '0')}`;
                if (!fechas.includes(d)) {
                  return (
                    <span key={d} aria-hidden className="grid h-10 place-items-center text-texto-suave/60">
                      {i + 1}
                    </span>
                  );
                }
                const elegido = d === fecha;
                const sinCupos = excluida(d);
                const sinAtencion = !sinCupos && !borrador[d] && delHorario(d).length === 0;
                const conError = Boolean(errores[d]?.bloques || errores[d]?.minutos);
                const estilo = elegido
                  ? 'border-2 border-primario font-semibold text-primario'
                  : conError
                    ? 'border border-peligro font-semibold text-peligro'
                    : sinCupos
                      ? 'border border-dashed border-peligro/50 bg-peligro/5 text-peligro'
                      : sinAtencion
                        ? 'border border-borde text-texto-suave'
                        : 'font-semibold text-texto hover:bg-primario-tenue';
                return (
                  <span key={d} className="grid place-items-center">
                    <button
                      type="button"
                      aria-pressed={elegido}
                      aria-label={etiquetaDia(d)}
                      onClick={() => elegir(d)}
                      className={`relative grid size-10 place-items-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none ${estilo}`}
                    >
                      {i + 1}
                      <span aria-hidden className="absolute bottom-1 flex gap-0.5">
                        {borrador[d] && <i className="size-1 rounded-full bg-primario" />}
                        {festivoEn(d) && <i className="size-1 rounded-full bg-amber-500" />}
                      </span>
                    </button>
                  </span>
                );
              })}
            </div>
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-borde pt-3 text-xs text-texto-suave">
              <span className="inline-flex items-center gap-1.5">
                <i className="size-2 rounded-full bg-primario" /> Personalizada
              </span>
              <span className="inline-flex items-center gap-1.5">
                <i className="size-2 rounded-full bg-amber-500" /> Festivo
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CalendarX2 aria-hidden className="size-3.5 text-peligro" /> Excluida
              </span>
              <span className="inline-flex items-center gap-1.5">
                <i className="size-2.5 rounded-full border border-texto-suave" /> Sin atención
              </span>
            </div>
          </section>

          <section className="flex flex-col gap-5 rounded-2xl border border-borde p-4 sm:p-5">
            <div>
              <h3 className="text-lg font-semibold capitalize">{fechaLarga(fecha)}</h3>
              <p className="mt-0.5 text-xs text-texto-suave">
                {borrador[fecha] ? 'Personalizado para esta agenda' : 'Horario predeterminado para este día'}
                {festivoEn(fecha) && ` · Festivo: ${festivoEn(fecha)?.nombre}`}
              </p>
              {excluida(fecha) && <p className="mt-2 text-xs text-peligro">Esta fecha está excluida: no tendrá cupos aunque la personalices.</p>}
            </div>

            <div className="flex flex-col gap-3">
              <h4 className="text-sm font-semibold">Horas de atención</h4>
              {actual.bloques.length === 0 && <p className="text-sm text-texto-suave">Sin bloques: no tendrá cupos este día.</p>}
              {actual.bloques.map((b, i) => (
                <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-3">
                  <Field
                    label="Desde"
                    aria-label={`Desde (bloque ${i + 1})`}
                    type="time"
                    value={b.horaInicio}
                    onChange={(ev) => editar({ bloques: actual.bloques.map((x, j) => (j === i ? { ...x, horaInicio: ev.target.value } : x)) })}
                  />
                  <Field
                    label="Hasta"
                    aria-label={`Hasta (bloque ${i + 1})`}
                    type="time"
                    value={b.horaFin}
                    onChange={(ev) => editar({ bloques: actual.bloques.map((x, j) => (j === i ? { ...x, horaFin: ev.target.value } : x)) })}
                  />
                  <button
                    type="button"
                    aria-label={`Quitar bloque ${i + 1}`}
                    title="Quitar bloque"
                    onClick={() => editar({ bloques: actual.bloques.filter((_, j) => j !== i) })}
                    className="grid size-10 place-items-center rounded-xl text-peligro transition-colors hover:bg-peligro/10 focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none"
                  >
                    <Trash2 aria-hidden className="size-4" />
                  </button>
                </div>
              ))}
              {e.bloques && <p className="text-sm text-peligro">{e.bloques}</p>}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button variant="fantasma" className="text-texto-suave" onClick={restablecerDia} disabled={!borrador[fecha]}>
                  <RotateCcw aria-hidden className="size-4" />
                  Restablecer día
                </Button>
                <Button
                  variant="contorno"
                  disabled={actual.bloques.length >= 12}
                  onClick={() => editar({ bloques: [...actual.bloques, { horaInicio: actual.bloques.at(-1)?.horaFin ?? '08:00', horaFin: '' }] })}
                >
                  <Plus aria-hidden className="size-4" />
                  Agregar bloque
                </Button>
              </div>
            </div>

            <div className="flex flex-col gap-1 border-t border-borde pt-4">
              <h4 className="text-sm font-semibold">Minutos por consulta</h4>
              <p className="mb-1 text-xs text-texto-suave">Esta duración se aplicará solo a los cupos de esta fecha.</p>
              <div className="max-w-44">
                <Field
                  label="Minutos por consulta"
                  className="w-full"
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
          </section>
        </div>
      </div>
    </Dialogo>
  );
}
