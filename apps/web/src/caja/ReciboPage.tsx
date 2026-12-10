import { useQuery } from '@tanstack/react-query';
import { nombreCompleto } from '@rutavital/shared';
import { LoaderCircle, Printer } from 'lucide-react';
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

  if (isPending) return <LoaderCircle aria-label="Cargando recibo" className="size-6 animate-spin text-primario" />;
  if (error) return <Alert tono="error">{error.message}</Alert>;

  const datos: [string, string][] = [
    ['Fecha', fechaHora(r.fecha)],
    ['Paciente', `${r.paciente.tipoDoc} ${r.paciente.numDoc} · ${nombreCompleto(r.paciente)}`],
    ['Concepto', CONCEPTO[r.concepto] ?? r.concepto],
    ['Medio de pago', MEDIOS_PAGO[r.medioPago]],
    ['Valor', enPesos(r.valor)],
    ['Cajero', r.cajero.nombre],
  ];

  return (
    <div className="flex max-w-xl flex-col gap-4">
      <div className="flex gap-3 print:hidden">
        <Button onClick={() => window.print()}>
          <Printer aria-hidden className="size-4" /> Imprimir
        </Button>
        <Link to="/caja" className="rounded-control px-4 py-2 text-sm font-medium text-primario hover:bg-primario-tenue">
          Volver a caja
        </Link>
      </div>

      <article className="relative rounded-control border border-borde bg-superficie p-6 print:border-0 print:p-0">
        <header className="mb-4 text-center">
          <p className="font-semibold">{r.sede.institucion.razonSocial}</p>
          <p className="text-sm">NIT {r.sede.institucion.nit}</p>
          <p className="text-sm">
            {r.sede.nombre}
            {r.sede.codigoHabilitacionReps && ` · REPS ${r.sede.codigoHabilitacionReps}`}
          </p>
          <h1 className="mt-3 text-lg font-semibold">Recibo {r.recibo}</h1>
        </header>
        <dl className="flex flex-col gap-2 text-sm">
          {datos.map(([etiqueta, valor]) => (
            <div key={etiqueta} className="flex justify-between gap-4 border-b border-borde pb-1">
              <dt className="text-texto-suave">{etiqueta}</dt>
              <dd className="text-right font-medium">{valor}</dd>
            </div>
          ))}
        </dl>
        {r.estado === 'anulado' && (
          <p className="mt-4 rounded-control border-2 border-peligro px-3 py-2 text-center font-semibold text-peligro">
            ANULADO{r.motivoAnulacion && ` · ${r.motivoAnulacion}`}
          </p>
        )}
      </article>
    </div>
  );
}
