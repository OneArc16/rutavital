import { useQuery } from '@tanstack/react-query';
import { cursoDeVida, esFechaValida, hoyEnBogota, nombreCompleto, TIPOS_ATENCION } from '@rutavital/shared';
import { ClipboardList, LoaderCircle } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useParams } from 'react-router';
import { CursoVidaChip, EstadoAdmisionChip } from '../components/chips';
import { TIPO_ATENCION_ETIQUETA } from '../components/etiquetas';
import { Alert, Button, Field, Select } from '../components/ui';
import { api } from '../lib/api';
import { enPesos } from '../lib/formato';
import { Soportes } from './Soportes';
import {
  MODALIDAD_ETIQUETA,
  useAccionAdmision,
  useAdmision,
  type Admision,
  type ContratoCandidato,
  type EstadoCapita,
  type Profesional,
} from './admision';

const PROFESION = (p: string) => (p === 'enfermeria' ? 'Enfermería' : 'Medicina');

/** Plan: register → activate (professional, date, contract, life course, cobro) → or cancel / no-show. */
export function AdmisionPage() {
  const { id = '' } = useParams();
  const { data: a, isPending, error } = useAdmision(id);

  if (isPending) return <LoaderCircle aria-label="Cargando admisión" className="size-6 animate-spin text-primario" />;
  if (error) return <Alert tono="error">{error.message}</Alert>;

  return (
    <section aria-labelledby="admision-titulo" className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <header className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-borde bg-superficie p-5 shadow-sm sm:p-6">
        <div className="flex min-w-0 items-start gap-4">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primario-tenue text-primario">
            <ClipboardList aria-hidden className="size-5" />
          </span>
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <p className="mb-1 text-sm font-medium text-primario">Admisiones</p>
            <h1 id="admision-titulo" className="text-2xl font-semibold tracking-tight sm:text-3xl">
              Admisión de {nombreCompleto(a.paciente)}
            </h1>
            <p className="mt-1 text-sm text-texto-suave">{a.paciente.tipoDoc} {a.paciente.numDoc}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-sm text-texto-suave">
          <span>Estado</span>
          <EstadoAdmisionChip estado={a.estado} />
        </div>
      </header>

      {a.estado === 'registrada' ? <ActivarAdmision admision={a} /> : <ResumenAdmision admision={a} />}
      {(a.estado === 'registrada' || a.estado === 'activada') && <Acciones admision={a} />}
      <Soportes admisionId={a.id} puedeSubir={a.estado === 'registrada' || a.estado === 'activada'} />
    </section>
  );
}

function ActivarAdmision({ admision: a }: { admision: Admision }) {
  const [tipo, setTipo] = useState('');
  const [profesionalId, setProfesionalId] = useState('');
  const [fecha, setFecha] = useState(hoyEnBogota);
  const [autorizacion, setAutorizacion] = useState('');
  const [contratoId, setContratoId] = useState('');
  const [errores, setErrores] = useState<Record<string, string>>({});
  const activar = useAccionAdmision(a.id, 'activar');
  const fechaOk = esFechaValida(fecha) && fecha >= hoyEnBogota();

  const profesionales = useQuery({ queryKey: ['profesionales'], queryFn: () => api.get<Profesional[]>('/profesionales') });
  const contratos = useQuery({
    queryKey: ['admision', a.id, 'contratos', fecha],
    queryFn: () => api.get<ContratoCandidato[]>(`/admisiones/${a.id}/contratos?fechaAtencion=${fecha}`),
    enabled: fechaOk,
  });
  const capita = useQuery({
    queryKey: ['capita', a.pacienteId, fecha],
    queryFn: () => api.get<EstadoCapita>(`/pacientes/${a.pacienteId}/capita?fecha=${fecha}`),
    enabled: fechaOk,
  });
  const candidatos = contratos.data ?? [];
  const consultandoContratos = contratos.isPending || contratos.isFetching;
  const muestraSelectorContrato = fechaOk && !consultandoContratos && !contratos.isError && candidatos.length > 1;

  function enviar(e: FormEvent) {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (!tipo) err.tipo = 'Obligatorio.';
    if (!profesionalId) err.profesional = 'Obligatorio.';
    if (!fechaOk) err.fecha = 'La fecha de atención no puede ser anterior a hoy.';
    // Never fall back to "particular" because the contracts are unknown (loading or failed).
    if (fechaOk && (contratos.isFetching || contratos.isError)) err.contrato = 'Consulte de nuevo los contratos antes de activar.';
    else if (candidatos.length > 1 && !candidatos.some((c) => c.id === contratoId)) err.contrato = 'Elija el contrato.';
    setErrores(err);
    if (Object.keys(err).length > 0) return;
    const contrato = candidatos.length === 1 ? candidatos[0].id : contratoId || undefined;
    activar.mutate({
      tipoAtencion: tipo,
      profesionalId,
      fechaAtencion: fecha,
      ...(autorizacion.trim() && { numeroAutorizacion: autorizacion.trim() }),
      ...(contrato && { contratoId: contrato }),
    });
  }

  return (
    <form aria-labelledby="activar-admision-titulo" onSubmit={enviar} noValidate className="rounded-2xl border border-borde bg-superficie shadow-sm">
      <div className="border-b border-borde px-4 py-4 sm:px-5">
        <h2 id="activar-admision-titulo" className="text-xl font-semibold tracking-tight">Activar admisión</h2>
        <p className="mt-1 text-sm text-texto-suave">Complete los datos de la atención y revise el contrato antes de activar.</p>
      </div>

      <div className="grid items-start gap-5 p-4 sm:p-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-6">
        <fieldset className="min-w-0">
          <legend className="text-sm font-semibold">Datos de la atención</legend>
          <p className="mt-1 mb-4 text-sm text-texto-suave">El tipo de atención, el profesional y la fecha son obligatorios.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="Tipo de atención" required className="w-full min-w-0" value={tipo} onChange={(e) => setTipo(e.target.value)} error={errores.tipo}>
              <option value="">Seleccione…</option>
              {TIPOS_ATENCION.map((t) => (
                <option key={t} value={t}>
                  {TIPO_ATENCION_ETIQUETA[t]}
                </option>
              ))}
            </Select>
            <Select label="Profesional" required className="w-full min-w-0" value={profesionalId} onChange={(e) => setProfesionalId(e.target.value)} error={errores.profesional}>
              <option value="">{profesionales.isPending ? 'Cargando…' : 'Seleccione…'}</option>
              {profesionales.data?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre} · {PROFESION(p.profesion)}
                </option>
              ))}
            </Select>
            <Field
              label="Fecha de atención"
              type="date"
              required
              className="w-full min-w-0"
              min={hoyEnBogota()}
              value={fecha}
              onChange={(e) => {
                // The candidates depend on the date: a choice made for another date no longer applies.
                setFecha(e.target.value);
                setContratoId('');
              }}
              error={errores.fecha}
            />
            <Field label="Número de autorización" className="w-full min-w-0" autoComplete="off" value={autorizacion} onChange={(e) => setAutorizacion(e.target.value)} ayuda="Si la EPS la exige." />
          </div>
        </fieldset>

        <section aria-labelledby="activar-admision-revision" className="min-w-0 rounded-xl border border-borde bg-fondo p-4">
          <h3 id="activar-admision-revision" className="mb-3 font-semibold">Antes de activar</h3>
          <dl className="space-y-3 text-sm [overflow-wrap:anywhere]">
            <div>
              <dt className="mb-1 font-medium">Contrato</dt>
              <dd className="text-texto-suave">
                {!fechaOk ? (
                  'Seleccione una fecha válida para consultar los contratos.'
                ) : consultandoContratos ? (
                  <span role="status">Consultando…</span>
                ) : contratos.isError ? (
                  <span className="text-peligro">No se pudieron consultar los contratos.</span>
                ) : candidatos.length === 0 ? (
                  'Sin contrato vigente: se atiende como particular.'
                ) : candidatos.length === 1 ? (
                  `${candidatos[0].numero} · ${MODALIDAD_ETIQUETA[candidatos[0].modalidad]}`
                ) : (
                  <Select label="Contrato aplicable" required className="w-full min-w-0" value={contratoId} onChange={(e) => setContratoId(e.target.value)} error={errores.contrato}>
                    <option value="">Seleccione…</option>
                    {candidatos.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.numero} · {MODALIDAD_ETIQUETA[c.modalidad]}
                      </option>
                    ))}
                  </Select>
                )}
                {!muestraSelectorContrato && errores.contrato && <p className="mt-1 text-sm text-peligro">{errores.contrato}</p>}
              </dd>
            </div>
            <div className="border-t border-borde pt-3">
              <dt className="mb-1 font-medium">Curso de vida</dt>
              <dd className="text-texto-suave">{fechaOk ? <CursoVidaChip curso={cursoDeVida(a.paciente.fechaNacimiento, fecha)} /> : '—'}</dd>
            </div>
            <div className="border-t border-borde pt-3">
              <dt className="mb-1 font-medium">Cápita</dt>
              <dd className="text-texto-suave">{capita.data ? (capita.data.enCapita ? capita.data.etiqueta : capita.data.motivo) : '—'}</dd>
            </div>
          </dl>
        </section>
      </div>

      <div className="space-y-3 border-t border-borde px-4 py-4 sm:px-5">
        {activar.error && <Alert tono="error">{activar.error.message}</Alert>}
        <div className="flex sm:justify-end">
          <Button type="submit" className="w-full sm:w-auto" cargando={activar.isPending}>
            Activar
          </Button>
        </div>
      </div>
    </form>
  );
}

function cobro(a: Admision): string {
  if (a.cobroExonerado) return 'Exonerado';
  if (a.cobroPendiente) return 'Cuota pendiente';
  if (a.cobroConcepto && a.cobroValor !== null) {
    return `${a.cobroConcepto === 'copago' ? 'Copago' : 'Cuota moderadora'} ${enPesos(a.cobroValor)}`;
  }
  return 'Sin cobro al ingreso';
}

function ResumenAdmision({ admision: a }: { admision: Admision }) {
  const datos: [string, string | null][] = [
    ['Tipo de atención', a.tipoAtencion && TIPO_ATENCION_ETIQUETA[a.tipoAtencion]],
    ['Profesional', a.profesional && `${a.profesional.nombre} · ${PROFESION(a.profesional.profesion)}`],
    ['Fecha de atención', a.fechaAtencion],
    ['Contrato', a.modalidadContrato ? MODALIDAD_ETIQUETA[a.modalidadContrato] : a.fechaAtencion && 'Particular'],
    ['Autorización', a.numeroAutorizacion],
    ['Cobro', a.fechaAtencion && cobro(a)],
    ['Detalle del cobro', a.cobroMotivo],
    ['Motivo de anulación', a.motivoAnulacion],
  ];
  return (
    <div className="rounded-control border border-borde bg-superficie p-4">
      {a.cursoVida && (
        <p className="mb-3">
          <CursoVidaChip curso={a.cursoVida} />
        </p>
      )}
      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        {datos
          .filter((d): d is [string, string] => Boolean(d[1]))
          .map(([etiqueta, valor]) => (
            <div key={etiqueta}>
              <dt className="text-texto-suave">{etiqueta}</dt>
              <dd className="font-medium">{valor}</dd>
            </div>
          ))}
      </dl>
    </div>
  );
}

/** Cancelling or a no-show are possible only before the professional opens the attention. */
function Acciones({ admision: a }: { admision: Admision }) {
  const [paso, setPaso] = useState<'ninguno' | 'anular' | 'inasistencia'>('ninguno');
  const [motivo, setMotivo] = useState('');
  const [errorMotivo, setErrorMotivo] = useState<string>();
  const anular = useAccionAdmision(a.id, 'anular');
  const noAsistio = useAccionAdmision(a.id, 'no-asistio');
  const fallo = anular.error ?? noAsistio.error;

  function confirmarAnulacion(e: FormEvent) {
    e.preventDefault();
    if (motivo.trim().length < 5) {
      setErrorMotivo('Escriba el motivo (mínimo 5 caracteres).');
      return;
    }
    anular.mutate({ motivo: motivo.trim() });
  }

  return (
    <div className="flex flex-col gap-3">
      {paso === 'ninguno' && (
        <div className="flex flex-wrap gap-3">
          <Button variant="contorno" onClick={() => setPaso('anular')}>
            Anular
          </Button>
          {a.estado === 'activada' && (
            <Button variant="contorno" onClick={() => setPaso('inasistencia')}>
              No asistió
            </Button>
          )}
        </div>
      )}
      {paso === 'anular' && (
        <form onSubmit={confirmarAnulacion} noValidate className="flex max-w-xl flex-col gap-3">
          <Field label="Motivo de anulación" value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} error={errorMotivo} autoFocus />
          <div className="flex gap-3">
            <Button type="submit" cargando={anular.isPending}>
              Confirmar anulación
            </Button>
            <Button type="button" variant="fantasma" onClick={() => setPaso('ninguno')}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
      {paso === 'inasistencia' && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm">¿Confirma que el paciente no asistió?</p>
          <Button onClick={() => noAsistio.mutate(undefined)} cargando={noAsistio.isPending}>
            Confirmar inasistencia
          </Button>
          <Button variant="fantasma" onClick={() => setPaso('ninguno')}>
            Cancelar
          </Button>
        </div>
      )}
      {fallo && <Alert tono="error">{fallo.message}</Alert>}
    </div>
  );
}
