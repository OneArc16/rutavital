import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { hoyEnBogota, nombreCompleto, TIPOS_ATENCION } from '@rutavital/shared';
import { CalendarClock, ListChecks, LoaderCircle, Search } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import type { Profesional } from '../admisiones/admision';
import { TIPO_ATENCION_ETIQUETA } from '../components/etiquetas';
import { Alert, Button, Field, Select } from '../components/ui';
import { api, session } from '../lib/api';
import { fechaHora, horaBogota } from '../lib/formato';
import { useCatalogo, usePacientePorDocumento } from '../pacientes/paciente';
import { ESTADO_CITA, type Cita, type Cupo } from './cita';
import { notificar } from '../lib/notificar';

const PROFESION = (p: string) => (p === 'enfermeria' ? 'Enfermería' : 'Medicina');

/** Citas S4, S6: admissions assign appointments in free slots and follow the day's appointments. */
export function CitasPage() {
  return (
    <section aria-labelledby="citas-titulo" className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      {/* The sidebar already says where the user is; the title stays for screen readers. */}
      <h1 id="citas-titulo" className="sr-only">
        Citas
      </h1>
      <AsignarCita />
      <CitasDelDia />
    </section>
  );
}

function Tarjeta({ titulo, descripcion, icono, extra, children }: { titulo: string; descripcion: string; icono: ReactNode; extra?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="rv-appear rounded-2xl border border-borde bg-superficie shadow-sm">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-borde px-4 py-4 sm:px-5">
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primario-tenue text-primario">{icono}</span>
          <div>
            <h2 id={id} className="text-lg font-semibold tracking-tight">
              {titulo}
            </h2>
            <p className="mt-1 text-sm text-texto-suave">{descripcion}</p>
          </div>
        </div>
        {extra}
      </header>
      {children}
    </section>
  );
}

function useRefrescarCitas() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['citas', session.sede()] }),
      queryClient.invalidateQueries({ queryKey: ['cupos'] }),
    ]);
}

function AsignarCita() {
  const [params] = useSearchParams();
  const [tipoDoc, setTipoDoc] = useState(params.get('tipoDoc') ?? 'CC');
  const [numDoc, setNumDoc] = useState(params.get('numDoc') ?? '');
  const [buscado, setBuscado] = useState({ tipoDoc: params.get('tipoDoc') ?? '', numDoc: params.get('numDoc') ?? '' });
  const [profesionalId, setProfesionalId] = useState('');
  const [fecha, setFecha] = useState(hoyEnBogota);
  const [cupoId, setCupoId] = useState('');
  const [tipoAtencion, setTipoAtencion] = useState('');
  const [nota, setNota] = useState('');
  const [error, setError] = useState<string>();
  const refrescar = useRefrescarCitas();

  const tipos = useCatalogo('tipo-documento');
  const paciente = usePacientePorDocumento(buscado.tipoDoc, buscado.numDoc);
  const profesionales = useQuery({ queryKey: ['profesionales'], queryFn: () => api.get<Profesional[]>('/profesionales') });
  const cupos = useQuery({
    queryKey: ['cupos', session.sede(), profesionalId, fecha],
    queryFn: () => api.get<Cupo[]>(`/profesionales/${profesionalId}/cupos?desde=${fecha}&hasta=${fecha}`),
    enabled: Boolean(profesionalId && fecha >= hoyEnBogota()),
  });

  const asignar = useMutation({
    mutationFn: (body: object) => api.post<Cita>('/citas', body),
    onSuccess: (c) => {
      notificar.exito('Cita asignada', `${nombreCompleto(c.paciente)} · ${fechaHora(c.inicio)} con ${c.profesional.nombre}`);
      setCupoId('');
      setNota('');
      void refrescar();
    },
  });

  function buscar(e: FormEvent) {
    e.preventDefault();
    const n = numDoc.trim().toUpperCase();
    if (n) setBuscado({ tipoDoc, numDoc: n });
  }

  function confirmar() {
    if (!paciente.data) return setError('Busque primero al paciente.');
    if (!profesionalId) return setError('Elija el profesional.');
    if (!cupoId) return setError('Elija un cupo libre.');
    setError(undefined);
    asignar.mutate({
      pacienteId: paciente.data.id,
      cupoId,
      ...(tipoAtencion && { tipoAtencion }),
      ...(nota.trim() && { nota: nota.trim() }),
    });
  }

  return (
    <Tarjeta titulo="Asignar cita" descripcion="Busque al paciente, elija profesional y día, y tome un cupo libre." icono={<CalendarClock aria-hidden className="size-4" />}>
      <div className="flex flex-col gap-5 px-4 py-5 sm:px-5">
        <form onSubmit={buscar} role="search" aria-label="Buscar paciente" className="flex flex-wrap items-end gap-3">
          <Select label="Tipo de documento" value={tipoDoc} onChange={(e) => setTipoDoc(e.target.value)}>
            {(tipos.data ?? [{ codigo: tipoDoc, nombre: tipoDoc }]).map((t) => (
              <option key={t.codigo} value={t.codigo}>
                {t.codigo} · {t.nombre}
              </option>
            ))}
          </Select>
          <div className="min-w-48 flex-1">
            <Field label="Número de documento" value={numDoc} onChange={(e) => setNumDoc(e.target.value)} autoComplete="off" />
          </div>
          <Button type="submit" variant="contorno" cargando={paciente.isFetching}>
            <Search aria-hidden className="size-4" /> Buscar
          </Button>
        </form>
        {paciente.data && (
          <p className="rounded-xl bg-fondo px-4 py-3 text-sm">
            <span className="font-semibold">{nombreCompleto(paciente.data)}</span>{' '}
            <span className="text-texto-suave">
              · {paciente.data.tipoDoc} {paciente.data.numDoc}
            </span>
          </p>
        )}
        {paciente.data === null && <p className="text-sm text-texto-suave">No hay un paciente con ese documento.</p>}

        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Profesional"
            value={profesionalId}
            onChange={(e) => {
              setProfesionalId(e.target.value);
              setCupoId('');
            }}
          >
            <option value="">{profesionales.isPending ? 'Cargando…' : 'Seleccione…'}</option>
            {profesionales.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre} · {PROFESION(p.profesion)}
              </option>
            ))}
          </Select>
          <Field
            label="Día"
            type="date"
            min={hoyEnBogota()}
            value={fecha}
            onChange={(e) => {
              if (!e.target.value) return;
              setFecha(e.target.value);
              setCupoId('');
            }}
          />
        </div>

        {profesionalId && (
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">Cupos</p>
            {cupos.isFetching && (
              <p role="status" className="flex items-center gap-2 text-sm text-texto-suave">
                <LoaderCircle aria-hidden className="size-4 text-primario motion-safe:animate-spin" /> Consultando cupos…
              </p>
            )}
            {cupos.error && <Alert tono="error">{cupos.error.message}</Alert>}
            {cupos.data?.length === 0 && <p className="text-sm text-texto-suave">El profesional no tiene cupos este día.</p>}
            {cupos.data && cupos.data.length > 0 && (
              <ul role="list" className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-8">
                {cupos.data.map((c) => {
                  const hora = horaBogota(c.inicio);
                  const elegido = cupoId === c.id;
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        disabled={!c.libre}
                        aria-pressed={c.libre ? elegido : undefined}
                        aria-label={c.libre ? hora : `${hora} ocupado`}
                        onClick={() => setCupoId(c.id)}
                        className={`w-full rounded-xl border px-2 py-2 text-sm font-medium tabular-nums transition-colors focus-visible:ring-2 focus-visible:ring-primario focus-visible:outline-none ${
                          !c.libre
                            ? 'cursor-not-allowed border-borde bg-fondo text-texto-suave line-through'
                            : elegido
                              ? 'border-primario bg-primario text-primario-contraste'
                              : 'border-borde bg-superficie hover:border-primario/40 hover:bg-primario-tenue'
                        }`}
                      >
                        {hora}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Tipo de atención" value={tipoAtencion} onChange={(e) => setTipoAtencion(e.target.value)}>
            <option value="">Sin definir</option>
            {TIPOS_ATENCION.map((t) => (
              <option key={t} value={t}>
                {TIPO_ATENCION_ETIQUETA[t]}
              </option>
            ))}
          </Select>
          <Field label="Nota" value={nota} maxLength={300} onChange={(e) => setNota(e.target.value)} autoComplete="off" />
        </div>

        {error && <p className="text-sm text-peligro">{error}</p>}
        {asignar.error && <Alert tono="error">{asignar.error.message}</Alert>}
        <div>
          <Button onClick={confirmar} cargando={asignar.isPending}>
            Asignar cita
          </Button>
        </div>
      </div>
    </Tarjeta>
  );
}

function CitasDelDia() {
  const [fecha, setFecha] = useState(hoyEnBogota);
  const citas = useQuery({ queryKey: ['citas', session.sede(), fecha], queryFn: () => api.get<Cita[]>(`/citas?fecha=${fecha}`) });

  return (
    <Tarjeta
      titulo="Citas del día"
      descripcion="Registre la llegada para abrir la admisión, o cancele con un motivo."
      icono={<ListChecks aria-hidden className="size-4" />}
      extra={
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Fecha
          <input
            type="date"
            value={fecha}
            onChange={(e) => e.target.value && setFecha(e.target.value)}
            className="min-h-10 rounded-xl border border-borde bg-fondo px-3 font-normal text-texto outline-none focus-visible:ring-2 focus-visible:ring-primario"
          />
        </label>
      }
    >
      {citas.isPending && (
        <div role="status" className="flex items-center justify-center gap-3 px-4 py-8 text-sm text-texto-suave">
          <LoaderCircle aria-hidden className="size-5 text-primario motion-safe:animate-spin" /> Cargando citas…
        </div>
      )}
      {citas.error && (
        <div className="p-4">
          <Alert tono="error">{citas.error.message}</Alert>
        </div>
      )}
      {citas.data?.length === 0 && <p className="px-4 py-8 text-center text-sm text-texto-suave">No hay citas este día.</p>}
      {citas.data && citas.data.length > 0 && (
        <ul role="list" className="divide-y divide-borde">
          {citas.data.map((c) => (
            <FilaCita key={c.id} cita={c} />
          ))}
        </ul>
      )}
    </Tarjeta>
  );
}

/** The current time, refreshed every minute, so "no-show" appears once an appointment starts. */
function useAhora() {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setAhora(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  return ahora;
}

function FilaCita({ cita: c }: { cita: Cita }) {
  const navigate = useNavigate();
  const refrescar = useRefrescarCitas();
  const [cancelando, setCancelando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [errorMotivo, setErrorMotivo] = useState<string>();
  const estado = ESTADO_CITA[c.estado];
  const ahora = useAhora();
  const deHoy = hoyEnBogota(new Date(c.inicio)) === hoyEnBogota(new Date(ahora));
  const empezo = Date.parse(c.inicio) <= ahora;

  const accion = useMutation({
    mutationFn: ({ ruta, body }: { ruta: string; body?: object }) => api.post<Cita>(`/citas/${c.id}/${ruta}`, body),
    onSuccess: (actualizada) => {
      void refrescar();
      const quien = nombreCompleto(actualizada.paciente);
      if (actualizada.estado === 'cancelada') notificar.exito('Cita cancelada', quien);
      if (actualizada.estado === 'no_asistio') notificar.exito('Inasistencia registrada', quien);
      if (actualizada.admisionId) {
        notificar.exito('Llegada registrada', `${quien}: se abrió la admisión.`);
        navigate(`/admisiones/${actualizada.admisionId}`);
      }
    },
  });

  function cancelar(e: FormEvent) {
    e.preventDefault();
    if (motivo.trim().length < 5) return setErrorMotivo('Escriba el motivo (mínimo 5 caracteres).');
    setErrorMotivo(undefined);
    accion.mutate({ ruta: 'cancelar', body: { motivo: motivo.trim() } });
  }

  return (
    <li className="flex flex-col gap-3 px-4 py-4 text-sm sm:px-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="rounded-full bg-primario-tenue px-3 py-1 font-semibold text-primario tabular-nums">{horaBogota(c.inicio)}</span>
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <p className="font-semibold">{nombreCompleto(c.paciente)}</p>
          <p className="text-texto-suave">
            {c.paciente.tipoDoc} {c.paciente.numDoc} · {c.profesional.nombre}
            {c.tipoAtencion && ` · ${TIPO_ATENCION_ETIQUETA[c.tipoAtencion]}`}
          </p>
        </div>
        <span className={`ml-auto inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${estado.clase}`}>{estado.etiqueta}</span>
      </div>
      {c.nota && <p className="text-texto-suave">Nota: {c.nota}</p>}
      {c.motivoCancelacion && <p className="text-texto-suave">Motivo: {c.motivoCancelacion}</p>}

      {c.estado === 'asignada' && !cancelando && (
        <div className="flex flex-wrap gap-2">
          {deHoy && (
            <Button onClick={() => accion.mutate({ ruta: 'llegada' })} cargando={accion.isPending}>
              Registrar llegada
            </Button>
          )}
          {empezo && (
            <Button variant="contorno" onClick={() => accion.mutate({ ruta: 'no-asistio' })} cargando={accion.isPending}>
              No asistió
            </Button>
          )}
          <Button variant="fantasma" onClick={() => setCancelando(true)}>
            Cancelar cita
          </Button>
        </div>
      )}
      {cancelando && (
        <form onSubmit={cancelar} noValidate className="flex max-w-xl flex-col gap-3 rounded-xl border border-borde bg-fondo p-4">
          <Field label="Motivo de cancelación" value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} error={errorMotivo} autoFocus />
          <div className="flex gap-3">
            <Button type="submit" cargando={accion.isPending}>
              Confirmar cancelación
            </Button>
            <Button type="button" variant="fantasma" onClick={() => setCancelando(false)}>
              Volver
            </Button>
          </div>
        </form>
      )}
      {accion.error && <Alert tono="error">{accion.error.message}</Alert>}
    </li>
  );
}
