import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LoaderCircle, Wallet } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { TIPO_ATENCION_ETIQUETA } from '../components/etiquetas';
import { Alert, Button, Field, Select } from '../components/ui';
import { api, session } from '../lib/api';
import { enPesos, fechaHora } from '../lib/formato';
import { MEDIOS_PAGO, type Cierre, type MedioPago, type PorCobrar, type Recibo, type Resumen } from './caja';

/** Everything on this page belongs to the signed-in cashier in the active sede. */
const clave = (que: string) => ['caja', session.sede(), que] as const;

/** Plan "Flujo de pago" and "Cierre de caja": collect, print, annul with a reason, close with the counted cash. */
export function CajaPage() {
  const pendientes = useQuery({ queryKey: clave('pendientes'), queryFn: () => api.get<PorCobrar[]>('/caja/pendientes') });
  const resumen = useQuery({ queryKey: clave('resumen'), queryFn: () => api.get<Resumen>('/caja/resumen') });
  const recibos = useQuery({ queryKey: clave('recibos'), queryFn: () => api.get<Recibo[]>('/caja/recibos') });
  const cerrada = Boolean(resumen.data?.cierre);

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <h1 className="flex items-center gap-2 text-xl font-semibold">
        <Wallet aria-hidden className="size-5 text-primario" /> Caja
      </h1>

      <Seccion titulo="Por cobrar" cargando={pendientes.isPending} error={pendientes.error}>
        {pendientes.data?.length === 0 && <p className="text-sm text-texto-suave">No hay cobros pendientes hoy.</p>}
        <ul className="divide-y divide-borde">
          {pendientes.data?.map((p) => <FilaPorCobrar key={p.admisionId} item={p} cerrada={cerrada} />)}
        </ul>
      </Seccion>

      <Seccion titulo="Resumen del día" cargando={resumen.isPending} error={resumen.error}>
        {resumen.data && <ResumenDia resumen={resumen.data} />}
      </Seccion>

      <Seccion titulo="Recibos de hoy" cargando={recibos.isPending} error={recibos.error}>
        {recibos.data?.length === 0 && <p className="text-sm text-texto-suave">Todavía no hay recibos hoy.</p>}
        <ul className="divide-y divide-borde">
          {recibos.data?.map((r) => <FilaRecibo key={r.id} recibo={r} cerrada={cerrada} />)}
        </ul>
      </Seccion>
    </div>
  );
}

function Seccion({ titulo, cargando, error, children }: { titulo: string; cargando: boolean; error: Error | null; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="rounded-control border border-borde bg-superficie">
      <h2 id={id} className="border-b border-borde px-4 py-3 font-semibold">
        {titulo}
      </h2>
      <div className="px-4 py-3">
        {cargando && <LoaderCircle aria-label={`Cargando ${titulo.toLowerCase()}`} className="size-5 animate-spin text-primario" />}
        {error && <Alert tono="error">{error.message}</Alert>}
        {children}
      </div>
    </section>
  );
}

/** After any cash action the three lists may change together. */
function useRefrescarCaja() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ['caja', session.sede()] });
}

function FilaPorCobrar({ item: p, cerrada }: { item: PorCobrar; cerrada: boolean }) {
  const [medio, setMedio] = useState<MedioPago>('efectivo');
  const [exonerando, setExonerando] = useState(false);
  const [justificacion, setJustificacion] = useState('');
  const [errorJustificacion, setErrorJustificacion] = useState<string>();
  const refrescar = useRefrescarCaja();
  const navigate = useNavigate();

  const cobrar = useMutation({
    mutationFn: () => api.post<Recibo>(`/admisiones/${p.admisionId}/recaudo`, { medioPago: medio }),
    onSuccess: (r) => {
      void refrescar();
      navigate(`/caja/recibos/${r.id}`);
    },
  });
  const exonerar = useMutation({
    mutationFn: () => api.post(`/admisiones/${p.admisionId}/exonerar`, { justificacion: justificacion.trim() }),
    onSuccess: () => void refrescar(),
  });

  function confirmarExoneracion(e: FormEvent) {
    e.preventDefault();
    if (justificacion.trim().length < 10) {
      setErrorJustificacion('Escriba la justificación (mínimo 10 caracteres).');
      return;
    }
    setErrorJustificacion(undefined);
    exonerar.mutate();
  }

  return (
    <li className="flex flex-col gap-3 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="font-medium">
          {p.paciente.nombres} {p.paciente.apellidos}
        </span>
        <span className="text-sm text-texto-suave">
          {p.paciente.tipoDoc} {p.paciente.numDoc}
          {p.tipoAtencion && ` · ${TIPO_ATENCION_ETIQUETA[p.tipoAtencion]}`}
        </span>
        {p.cobroPendiente ? (
          <span className="text-sm text-advertencia">{p.cobroMotivo}</span>
        ) : (
          <span className="ml-auto font-semibold">{p.cobroValor !== null && enPesos(p.cobroValor)}</span>
        )}
      </div>

      {!exonerando && (
        <div className="flex flex-wrap items-end gap-3">
          {!p.cobroPendiente && (
            <>
              <Select label="Medio de pago" value={medio} onChange={(e) => setMedio(e.target.value as MedioPago)}>
                {Object.entries(MEDIOS_PAGO).map(([valor, etiqueta]) => (
                  <option key={valor} value={valor}>
                    {etiqueta}
                  </option>
                ))}
              </Select>
              <Button onClick={() => cobrar.mutate()} cargando={cobrar.isPending} disabled={cerrada}>
                Cobrar
              </Button>
            </>
          )}
          <Button variant="contorno" onClick={() => setExonerando(true)}>
            Exonerar
          </Button>
        </div>
      )}
      {exonerando && (
        <form onSubmit={confirmarExoneracion} noValidate className="flex max-w-xl flex-col gap-3">
          <Field
            label="Justificación"
            value={justificacion}
            maxLength={500}
            onChange={(e) => setJustificacion(e.target.value)}
            error={errorJustificacion}
            ayuda="Queda en la auditoría con el valor anterior."
          />
          <div className="flex gap-3">
            <Button type="submit" cargando={exonerar.isPending}>
              Confirmar exoneración
            </Button>
            <Button type="button" variant="fantasma" onClick={() => setExonerando(false)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
      {cerrada && !p.cobroPendiente && <p className="text-sm text-texto-suave">La caja de hoy está cerrada.</p>}
      {(cobrar.error ?? exonerar.error) && <Alert tono="error">{(cobrar.error ?? exonerar.error)!.message}</Alert>}
    </li>
  );
}

function ResumenDia({ resumen: r }: { resumen: Resumen }) {
  const [contado, setContado] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [errorContado, setErrorContado] = useState<string>();
  const refrescar = useRefrescarCaja();
  const cerrar = useMutation({
    mutationFn: (body: { efectivoContado: number; observaciones?: string }) => api.post<Cierre>('/caja/cierre', body),
    onSuccess: () => void refrescar(),
  });
  const cierre = r.cierre ?? cerrar.data ?? null;

  function enviar(e: FormEvent) {
    e.preventDefault();
    const valor = Number(contado);
    if (contado.trim() === '' || !Number.isFinite(valor) || valor < 0) {
      setErrorContado('Escriba el efectivo contado, en pesos.');
      return;
    }
    setErrorContado(undefined);
    cerrar.mutate({ efectivoContado: valor, ...(observaciones.trim() && { observaciones: observaciones.trim() }) });
  }

  const filas: [string, string][] = [
    ...(Object.keys(MEDIOS_PAGO) as MedioPago[]).map(
      (m): [string, string] => [MEDIOS_PAGO[m], `${enPesos(r.porMedio[m].total)} (${r.porMedio[m].cantidad})`],
    ),
    ['Anulados', `${enPesos(r.anulados.total)} (${r.anulados.cantidad})`],
    ['Total recaudado', enPesos(r.total)],
  ];

  return (
    <div className="flex flex-col gap-4">
      <dl className="grid gap-3 text-sm sm:grid-cols-3">
        {filas.map(([etiqueta, valor]) => (
          <div key={etiqueta}>
            <dt className="text-texto-suave">{etiqueta}</dt>
            <dd className="font-medium">{valor}</dd>
          </div>
        ))}
      </dl>
      {cierre ? (
        <div className="rounded-control bg-primario-tenue px-3 py-2 text-sm">
          <p className="font-medium">Caja cerrada</p>
          <p>
            Efectivo esperado {enPesos(cierre.totalEfectivo)} · contado {enPesos(cierre.efectivoContado)} · diferencia{' '}
            <span className={cierre.diferencia === 0 ? '' : 'font-semibold text-peligro'}>{enPesos(cierre.diferencia)}</span>
          </p>
          {cierre.observaciones && <p className="text-texto-suave">{cierre.observaciones}</p>}
        </div>
      ) : (
        <form onSubmit={enviar} noValidate className="flex flex-wrap items-end gap-3">
          <div className="w-48">
            <Field label="Efectivo contado" inputMode="numeric" value={contado} onChange={(e) => setContado(e.target.value)} error={errorContado} />
          </div>
          <div className="min-w-56 flex-1">
            <Field label="Observaciones" value={observaciones} maxLength={500} onChange={(e) => setObservaciones(e.target.value)} />
          </div>
          <Button type="submit" variant="contorno" cargando={cerrar.isPending}>
            Cerrar caja
          </Button>
        </form>
      )}
      {cerrar.error && <Alert tono="error">{cerrar.error.message}</Alert>}
    </div>
  );
}

function FilaRecibo({ recibo: r, cerrada }: { recibo: Recibo; cerrada: boolean }) {
  const [anulando, setAnulando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [errorMotivo, setErrorMotivo] = useState<string>();
  const refrescar = useRefrescarCaja();
  const anular = useMutation({
    mutationFn: () => api.post<Recibo>(`/recaudos/${r.id}/anular`, { motivo: motivo.trim() }),
    onSuccess: () => {
      setAnulando(false);
      void refrescar();
    },
  });

  function confirmar(e: FormEvent) {
    e.preventDefault();
    if (motivo.trim().length < 5) {
      setErrorMotivo('Escriba el motivo (mínimo 5 caracteres).');
      return;
    }
    setErrorMotivo(undefined);
    anular.mutate();
  }

  return (
    <li className="flex flex-col gap-2 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <Link to={`/caja/recibos/${r.id}`} className="font-medium text-primario hover:underline">
          {r.recibo}
        </Link>
        <span>
          {r.paciente.nombres} {r.paciente.apellidos}
        </span>
        <span className="text-texto-suave">
          {MEDIOS_PAGO[r.medioPago]} · {fechaHora(r.fecha)}
        </span>
        <span className={`ml-auto font-semibold ${r.estado === 'anulado' ? 'text-texto-suave line-through' : ''}`}>{enPesos(r.valor)}</span>
        {r.estado === 'anulado' && <span className="text-peligro">Anulado</span>}
        {r.estado === 'vigente' && !cerrada && !anulando && (
          <Button variant="fantasma" onClick={() => setAnulando(true)}>
            Anular
          </Button>
        )}
      </div>
      {anulando && (
        <form onSubmit={confirmar} noValidate className="flex max-w-xl flex-col gap-3">
          <Field label="Motivo de anulación" value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} error={errorMotivo} autoFocus />
          <div className="flex gap-3">
            <Button type="submit" cargando={anular.isPending}>
              Confirmar anulación
            </Button>
            <Button type="button" variant="fantasma" onClick={() => setAnulando(false)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
      {anular.error && <Alert tono="error">{anular.error.message}</Alert>}
    </li>
  );
}
