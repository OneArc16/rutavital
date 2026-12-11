import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { nombreCompleto } from '@rutavital/shared';
import { LoaderCircle } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { TIPO_ATENCION_ETIQUETA } from '../components/etiquetas';
import { Alert, Button, Field, Select } from '../components/ui';
import { api, session } from '../lib/api';
import { enPesos, fechaHora } from '../lib/formato';
import { MEDIOS_PAGO, type Cierre, type MedioPago, type PorCobrar, type Recibo, type Resumen } from './caja';
import { notificar } from '../lib/notificar';

/** Everything on this page belongs to the signed-in cashier in the active sede. */
const clave = (que: string) => ['caja', session.sede(), que] as const;

/** Plan "Flujo de pago" and "Cierre de caja": collect, print, annul with a reason, close with the counted cash. */
export function CajaPage() {
  const pendientes = useQuery({ queryKey: clave('pendientes'), queryFn: () => api.get<PorCobrar[]>('/caja/pendientes') });
  const resumen = useQuery({ queryKey: clave('resumen'), queryFn: () => api.get<Resumen>('/caja/resumen') });
  const recibos = useQuery({ queryKey: clave('recibos'), queryFn: () => api.get<Recibo[]>('/caja/recibos') });
  const cerrada = Boolean(resumen.data?.cierre);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      {/* The sidebar already says where the user is; the title stays for screen readers. */}
      <h1 className="sr-only">Caja</h1>

      <section aria-labelledby="caja-por-cobrar" className="rounded-2xl border border-borde bg-superficie shadow-sm">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-borde px-4 py-4 sm:px-5">
          <div>
            <h2 id="caja-por-cobrar" className="text-lg font-semibold tracking-tight">Por cobrar</h2>
            <p className="mt-1 text-sm text-texto-suave">Confirme el paciente y el valor antes de registrar el pago.</p>
          </div>
          {pendientes.data && (
            <span className="rounded-full bg-primario-tenue px-3 py-1 text-sm font-medium text-primario">
              {pendientes.data.length} {pendientes.data.length === 1 ? 'admisión' : 'admisiones'}
            </span>
          )}
        </header>
        {pendientes.isPending && (
          <div role="status" className="flex items-center justify-center gap-3 px-4 py-8 text-sm text-texto-suave">
            <LoaderCircle aria-hidden className="size-5 shrink-0 text-primario motion-safe:animate-spin" />
            Cargando cobros pendientes…
          </div>
        )}
        {pendientes.error && <div className="p-4"><Alert tono="error">{pendientes.error.message}</Alert></div>}
        {pendientes.data?.length === 0 && (
          <p className="px-4 py-8 text-center text-sm text-texto-suave">No hay cobros pendientes hoy.</p>
        )}
        {pendientes.data && pendientes.data.length > 0 && (
          <ul role="list" className="rv-appear divide-y divide-borde">
            {pendientes.data.map((p) => <FilaPorCobrar key={p.admisionId} item={p} cerrada={cerrada} />)}
          </ul>
        )}
      </section>

      <Seccion
        titulo="Resumen del día"
        descripcion="Totales de sus recibos por medio de pago y cierre con el efectivo contado."
        cargando={resumen.isPending}
        error={resumen.error}
      >
        {resumen.data && <ResumenDia resumen={resumen.data} />}
      </Seccion>

      <Seccion
        titulo="Recibos de hoy"
        descripcion="Abra un recibo para imprimirlo; anule solo con un motivo y antes del cierre."
        cargando={recibos.isPending}
        error={recibos.error}
      >
        {recibos.data?.length === 0 && <p className="px-4 py-8 text-center text-sm text-texto-suave">Todavía no hay recibos hoy.</p>}
        {recibos.data && recibos.data.length > 0 && (
          <ul role="list" className="rv-appear divide-y divide-borde">
            {recibos.data.map((r) => (
              <FilaRecibo key={r.id} recibo={r} cerrada={cerrada} />
            ))}
          </ul>
        )}
      </Seccion>
    </div>
  );
}

function Seccion({
  titulo,
  descripcion,
  cargando,
  error,
  children,
}: {
  titulo: string;
  descripcion: string;
  cargando: boolean;
  error: Error | null;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="rounded-2xl border border-borde bg-superficie shadow-sm">
      <header className="border-b border-borde px-4 py-4 sm:px-5">
        <h2 id={id} className="text-lg font-semibold tracking-tight">
          {titulo}
        </h2>
        <p className="mt-1 text-sm text-texto-suave">{descripcion}</p>
      </header>
      {cargando && (
        <div role="status" className="flex items-center justify-center gap-3 px-4 py-8 text-sm text-texto-suave">
          <LoaderCircle aria-hidden className="size-5 shrink-0 text-primario motion-safe:animate-spin" />
          Cargando {titulo.toLowerCase()}…
        </div>
      )}
      {error && (
        <div className="p-4">
          <Alert tono="error">{error.message}</Alert>
        </div>
      )}
      {children}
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
      notificar.exito(`Pago registrado: recibo ${r.recibo}`, `${nombreCompleto(p.paciente)} · ${enPesos(r.valor)}`);
      navigate(`/caja/recibos/${r.id}`);
    },
  });
  const exonerar = useMutation({
    mutationFn: () => api.post(`/admisiones/${p.admisionId}/exonerar`, { justificacion: justificacion.trim() }),
    onSuccess: () => {
      void refrescar();
      notificar.exito('Cobro exonerado', nombreCompleto(p.paciente));
    },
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
    <li className="space-y-4 px-4 py-5 sm:px-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <h3 className="font-semibold">{nombreCompleto(p.paciente)}</h3>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm text-texto-suave">
            <span>{p.paciente.tipoDoc} {p.paciente.numDoc}</span>
            {p.tipoAtencion && <span>{TIPO_ATENCION_ETIQUETA[p.tipoAtencion]}</span>}
          </div>
        </div>
        {p.cobroPendiente ? (
          <div className="rounded-control border-l-2 border-advertencia bg-fondo px-3 py-2 text-sm [overflow-wrap:anywhere] sm:max-w-xs">
            <p className="font-semibold">Pendiente de liquidación</p>
            {p.cobroMotivo && <p className="mt-1 text-texto-suave">{p.cobroMotivo}</p>}
          </div>
        ) : p.cobroValor !== null && (
          <dl className="self-start rounded-xl bg-primario-tenue px-3 py-2 text-primario sm:shrink-0 sm:text-right">
            <dt className="text-xs font-medium">Valor a cobrar</dt>
            <dd className="mt-0.5 text-lg font-semibold tabular-nums">{enPesos(p.cobroValor)}</dd>
          </dl>
        )}
      </div>

      {!exonerando && (
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          {!p.cobroPendiente && (
            <>
              <Select label="Medio de pago" className="w-full sm:w-48" value={medio} onChange={(e) => setMedio(e.target.value as MedioPago)}>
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
        <form onSubmit={confirmarExoneracion} noValidate className="flex max-w-xl flex-col gap-3 rounded-xl border border-borde bg-fondo p-3 sm:p-4">
          <Field
            label="Justificación"
            value={justificacion}
            maxLength={500}
            onChange={(e) => setJustificacion(e.target.value)}
            error={errorJustificacion}
            ayuda="Queda en la auditoría con el valor anterior."
          />
          <div className="flex flex-col gap-2 sm:flex-row">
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
    onSuccess: (c) => {
      void refrescar();
      if (c.diferencia === 0) notificar.exito('Caja cerrada', 'El efectivo contado coincide con lo recaudado.');
      else notificar.aviso('Caja cerrada con diferencia', `Diferencia de ${enPesos(c.diferencia)} en efectivo.`);
    },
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

  const recibos = (n: number) => (n === 1 ? '1 recibo' : `${n} recibos`);
  const filas: { etiqueta: string; valor: number; detalle: string }[] = [
    ...(Object.keys(MEDIOS_PAGO) as MedioPago[]).map((m) => ({
      etiqueta: MEDIOS_PAGO[m],
      valor: r.porMedio[m].total,
      detalle: recibos(r.porMedio[m].cantidad),
    })),
    { etiqueta: 'Anulados', valor: r.anulados.total, detalle: recibos(r.anulados.cantidad) },
  ];

  return (
    <div className="flex flex-col gap-5 px-4 py-5 sm:px-5">
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {filas.map(({ etiqueta, valor, detalle }) => (
          <div key={etiqueta} className="rounded-xl border border-borde bg-fondo px-3 py-3">
            <dt className="text-xs font-medium text-texto-suave">{etiqueta}</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums">{enPesos(valor)}</dd>
            <dd className="text-xs text-texto-suave">{detalle}</dd>
          </div>
        ))}
        <div className="rounded-xl bg-primario-tenue px-3 py-3 text-primario">
          <dt className="text-xs font-medium">Total recaudado</dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums">{enPesos(r.total)}</dd>
        </div>
      </dl>
      {cierre ? (
        <div className="rounded-xl border-l-2 border-exito bg-fondo px-4 py-3 text-sm">
          <p className="font-semibold text-exito">Caja cerrada</p>
          <dl className="mt-2 grid gap-2 sm:grid-cols-3">
            <div>
              <dt className="text-xs text-texto-suave">Efectivo esperado</dt>
              <dd className="font-semibold tabular-nums">{enPesos(cierre.totalEfectivo)}</dd>
            </div>
            <div>
              <dt className="text-xs text-texto-suave">Efectivo contado</dt>
              <dd className="font-semibold tabular-nums">{enPesos(cierre.efectivoContado)}</dd>
            </div>
            <div>
              <dt className="text-xs text-texto-suave">Diferencia</dt>
              <dd className={`font-semibold tabular-nums ${cierre.diferencia === 0 ? '' : 'text-peligro'}`}>{enPesos(cierre.diferencia)}</dd>
            </div>
          </dl>
          {cierre.observaciones && <p className="mt-2 text-texto-suave">{cierre.observaciones}</p>}
        </div>
      ) : (
        <form onSubmit={enviar} noValidate className="flex flex-wrap items-end gap-3 border-t border-borde pt-5">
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
      notificar.exito(`Recibo ${r.recibo} anulado`);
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
    <li className="space-y-3 px-4 py-4 text-sm sm:px-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Link
          to={`/caja/recibos/${r.id}`}
          className="rounded-full bg-primario-tenue px-3 py-1 font-mono text-xs font-semibold text-primario hover:underline"
        >
          {r.recibo}
        </Link>
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <p className="font-semibold">{nombreCompleto(r.paciente)}</p>
          <p className="text-texto-suave">
            {MEDIOS_PAGO[r.medioPago]} · {fechaHora(r.fecha)}
          </p>
        </div>
        <span className="ml-auto flex items-center gap-3">
          {r.estado === 'anulado' && (
            <span className="rounded-full bg-peligro/10 px-2 py-0.5 text-xs font-medium text-peligro">Anulado</span>
          )}
          <span className={`text-base font-semibold tabular-nums ${r.estado === 'anulado' ? 'text-texto-suave line-through' : ''}`}>
            {enPesos(r.valor)}
          </span>
          {r.estado === 'vigente' && !cerrada && !anulando && (
            <Button variant="fantasma" onClick={() => setAnulando(true)}>
              Anular
            </Button>
          )}
        </span>
      </div>
      {anulando && (
        <form onSubmit={confirmar} noValidate className="flex max-w-xl flex-col gap-3 rounded-xl border border-borde bg-fondo p-4">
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
