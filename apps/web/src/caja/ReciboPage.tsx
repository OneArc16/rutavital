import { useQuery } from '@tanstack/react-query';
import { nombreCompleto } from '@rutavital/shared';
import { ArrowLeft, LoaderCircle, Printer, ReceiptText } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { Alert, Button } from '../components/ui';
import { api, session } from '../lib/api';
import { enPesos, fechaHora } from '../lib/formato';
import { MEDIOS_PAGO, type Recibo } from './caja';

interface ReciboImpreso extends Recibo {
  sede: { nombre: string; codigoHabilitacionReps: string | null; institucion: { razonSocial: string; nit: string } };
  cajero: { nombre: string };
}

const CONCEPTO: Record<string, string> = { cuota_moderadora: 'Cuota moderadora', copago: 'Copago' };

/** Printable receipt; the browser's print dialog also saves it as PDF. The shell is hidden when printing. */
export function ReciboPage() {
  const { id = '' } = useParams();
  const { data: r, isPending, error } = useQuery({
    queryKey: ['caja', session.sede(), 'recibo', id],
    queryFn: () => api.get<ReciboImpreso>(`/recaudos/${id}`),
  });

  if (isPending) {
    return (
      <div role="status" className="flex items-center justify-center gap-3 py-12 text-sm text-texto-suave">
        <LoaderCircle aria-hidden className="size-5 text-primario motion-safe:animate-spin" /> Cargando recibo…
      </div>
    );
  }
  if (error) return <Alert tono="error">{error.message}</Alert>;

  const anulado = r.estado === 'anulado';
  const datos: [string, string][] = [
    ['Fecha', fechaHora(r.fecha)],
    ['Paciente', `${r.paciente.tipoDoc} ${r.paciente.numDoc} · ${nombreCompleto(r.paciente)}`],
    ['Concepto', CONCEPTO[r.concepto] ?? r.concepto],
    ['Medio de pago', MEDIOS_PAGO[r.medioPago]],
    ['Cajero', r.cajero.nombre],
  ];

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link to="/caja" className="inline-flex items-center gap-2 rounded-control px-3 py-2 text-sm font-medium text-primario hover:bg-primario-tenue">
          <ArrowLeft aria-hidden className="size-4" /> Volver a caja
        </Link>
        <Button onClick={() => window.print()}>
          <Printer aria-hidden className="size-4" /> Imprimir
        </Button>
      </div>

      <article className="rv-appear relative overflow-hidden rounded-2xl border border-borde bg-superficie shadow-sm print:rounded-none print:border-0 print:shadow-none">
        <header className="border-b border-dashed border-borde px-6 py-6 text-center">
          <span className="mx-auto mb-3 grid size-11 place-items-center rounded-xl bg-primario-tenue text-primario print:hidden">
            <ReceiptText aria-hidden className="size-5" />
          </span>
          <p className="font-semibold">{r.sede.institucion.razonSocial}</p>
          <p className="text-sm text-texto-suave">NIT {r.sede.institucion.nit}</p>
          <p className="text-sm text-texto-suave">
            {r.sede.nombre}
            {r.sede.codigoHabilitacionReps && ` · REPS ${r.sede.codigoHabilitacionReps}`}
          </p>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight">Recibo {r.recibo}</h1>
        </header>

        <dl className="flex flex-col gap-3 px-6 py-5 text-sm">
          {datos.map(([etiqueta, valor]) => (
            <div key={etiqueta} className="flex justify-between gap-4">
              <dt className="text-texto-suave">{etiqueta}</dt>
              <dd className="text-right font-medium [overflow-wrap:anywhere]">{valor}</dd>
            </div>
          ))}
        </dl>

        <div className="mx-6 mb-6 flex items-baseline justify-between rounded-xl bg-primario-tenue px-4 py-3 text-primario print:bg-transparent print:px-0">
          <span className="text-sm font-medium">Valor</span>
          <span className={`text-2xl font-semibold tabular-nums ${anulado ? 'line-through' : ''}`}>{enPesos(r.valor)}</span>
        </div>

        {anulado && (
          <p className="mx-6 mb-6 rounded-xl border-2 border-peligro px-3 py-2 text-center font-semibold text-peligro">
            ANULADO{r.motivoAnulacion && ` · ${r.motivoAnulacion}`}
          </p>
        )}
      </article>
    </div>
  );
}
