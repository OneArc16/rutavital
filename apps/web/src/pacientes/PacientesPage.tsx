import { LoaderCircle, Search, UserPlus } from 'lucide-react';
import { nombreCompleto } from '@rutavital/shared';
import { useId, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useRegistrarAdmision } from '../admisiones/admision';
import { usePermisos } from '../app/modulos';
import { Alert, Button, Field, Select } from '../components/ui';
import { ProximasCitas } from '../citas/ProximasCitas';
import { Acompanantes } from './Acompanantes';
import {
  afiliacion,
  documentoQuery,
  SEXO_ETIQUETA,
  useCatalogo,
  usePacientePorDocumento,
  ZONA_ETIQUETA,
  type Paciente,
} from './paciente';

/** Plan: admissions find the patient by document before registering anyone. */
export function PacientesPage() {
  const [params, setParams] = useSearchParams();
  const tipoDoc = params.get('tipoDoc') ?? '';
  const numDoc = params.get('numDoc') ?? '';
  const [tipo, setTipo] = useState(tipoDoc || 'CC');
  const [numero, setNumero] = useState(numDoc);
  const tipos = useCatalogo('tipo-documento');
  const { data: paciente, isFetching, error } = usePacientePorDocumento(tipoDoc, numDoc);
  const permisos = usePermisos();
  const navigate = useNavigate();

  function buscar(e: FormEvent) {
    e.preventDefault();
    const n = numero.trim().toUpperCase();
    if (n) setParams({ tipoDoc: tipo, numDoc: n });
  }

  return (
    <section aria-labelledby="pacientes-titulo" className="mx-auto w-full max-w-screen-2xl space-y-6">
      {/* The sidebar already says where the user is; the title stays for screen readers. */}
      <h1 id="pacientes-titulo" className="sr-only">
        Pacientes
      </h1>

      <form onSubmit={buscar} role="search" aria-labelledby="pacientes-busqueda" className="rounded-2xl border border-borde bg-superficie p-4 shadow-sm sm:p-5">
        <h2 id="pacientes-busqueda" className="mb-4 font-semibold">Buscar por documento</h2>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
          <Select label="Tipo de documento" className="w-full min-w-0" value={tipo} onChange={(e) => setTipo(e.target.value)}>
            {(tipos.data ?? [{ codigo: tipo, nombre: tipo }]).map((t) => (
              <option key={t.codigo} value={t.codigo}>
                {t.codigo} · {t.nombre}
              </option>
            ))}
          </Select>
          <Field label="Número de documento" className="w-full min-w-0" value={numero} onChange={(e) => setNumero(e.target.value)} autoComplete="off" autoFocus />
          <Button type="submit" cargando={isFetching}>
            <Search aria-hidden className="size-4" /> Buscar
          </Button>
        </div>
      </form>

      {isFetching && !paciente && (
        <div role="status" className="flex min-h-28 items-center justify-center gap-3 rounded-2xl border border-borde bg-superficie p-4 text-sm text-texto-suave">
          <LoaderCircle aria-hidden className="size-5 shrink-0 text-primario motion-safe:animate-spin" />
          Buscando paciente…
        </div>
      )}
      {error && <Alert tono="error">{error.message}</Alert>}
      {paciente === null && (
        <div className="rv-appear flex flex-col gap-4 rounded-2xl border border-dashed border-borde bg-superficie p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <h2 className="font-semibold">Paciente no encontrado</h2>
            <p role="status" className="mt-1 text-sm text-texto-suave">No hay un paciente con {tipoDoc} {numDoc}.</p>
          </div>
          {permisos.has('paciente.crear') && (
            <Button variant="contorno" className="shrink-0" onClick={() => navigate(`/pacientes/nuevo?${documentoQuery(tipoDoc, numDoc)}`)}>
              <UserPlus aria-hidden className="size-4" /> Registrar paciente
            </Button>
          )}
        </div>
      )}
      {paciente && (
        <FichaPaciente
          paciente={paciente}
          puedeEditar={permisos.has('paciente.editar')}
          puedeAdmitir={permisos.has('admision.gestionar')}
          puedeCitar={permisos.has('cita.gestionar')}
        />
      )}
    </section>
  );
}

function FichaPaciente({
  paciente: p,
  puedeEditar,
  puedeAdmitir,
  puedeCitar,
}: {
  paciente: Paciente;
  puedeEditar: boolean;
  puedeAdmitir: boolean;
  puedeCitar: boolean;
}) {
  const id = useId();
  const registrar = useRegistrarAdmision();
  const iniciales = `${p.primerNombre.trim().charAt(0)}${p.primerApellido.trim().charAt(0)}`.toUpperCase();
  const secciones: { titulo: string; datos: [string, string][] }[] = [
    {
      titulo: 'Datos personales',
      datos: [
        ['Edad', p.edad === 1 ? '1 año' : `${p.edad} años`],
        ['Fecha de nacimiento', p.fechaNacimiento],
        ['Sexo biológico', SEXO_ETIQUETA[p.sexoBiologico]],
      ],
    },
    {
      titulo: 'Afiliación en salud',
      datos: [
        ['Afiliación', afiliacion(p)],
        ['EPS', p.eps?.nombre ?? 'Sin EPS'],
      ],
    },
    {
      titulo: 'Contacto',
      datos: [
        ['Municipio', `${p.municipio.nombre} (${p.municipio.departamentoNombre})${p.zona ? ` · ${ZONA_ETIQUETA[p.zona]}` : ''}`],
        ['Teléfono', p.telefono ?? '—'],
        ['Correo', p.email ?? '—'],
        ['Dirección', p.direccion ?? '—'],
      ],
    },
  ];
  return (
    <section aria-labelledby={id} className="rv-appear rounded-2xl border border-borde bg-superficie shadow-sm">
      <header className="flex flex-col gap-4 border-b border-borde p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-xl bg-primario-tenue font-semibold text-primario">
            {iniciales}
          </span>
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <h2 id={id} className="text-xl font-semibold tracking-tight sm:text-2xl">{nombreCompleto(p)}</h2>
            <p className="mt-1 inline-block rounded-full bg-primario-tenue px-2.5 py-1 text-sm font-medium text-primario">
              {p.tipoDoc} {p.numDoc}
            </p>
          </div>
        </div>
        {(puedeEditar || puedeAdmitir) && (
          <div className="flex flex-wrap gap-2 lg:shrink-0">
            {puedeEditar && (
              <Link
                to={`/pacientes/editar?${documentoQuery(p.tipoDoc, p.numDoc)}`}
                className="inline-flex min-h-10 items-center justify-center rounded-control border border-borde px-4 text-sm font-medium text-texto transition-colors hover:bg-primario-tenue"
              >
                Editar datos
              </Link>
            )}
            {puedeAdmitir && (
              <Button onClick={() => registrar.mutate(p.id)} cargando={registrar.isPending}>
                Registrar admisión
              </Button>
            )}
          </div>
        )}
      </header>
      {registrar.error && (
        <div className="px-4 pt-3">
          <Alert tono="error">{registrar.error.message}</Alert>
        </div>
      )}
      {/* Wide screens: the data on the left, companions and appointments in a side column (less scrolling). */}
      <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(20rem,26rem)]">
      <div className="grid content-start gap-3 p-4 sm:p-5 lg:grid-cols-3 lg:gap-4">
        {secciones.map(({ titulo, datos }) => (
          <div key={titulo} className="min-w-0 rounded-xl border border-borde bg-fondo p-4">
            <h3 className="mb-3 text-sm font-semibold">{titulo}</h3>
            <dl className="space-y-2.5 text-sm [overflow-wrap:anywhere]">
              {datos.map(([etiqueta, valor]) => (
                <div key={etiqueta}>
                  <dt className="text-texto-suave">{etiqueta}</dt>
                  <dd className="font-medium">{valor}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
      <div className="divide-y divide-borde border-t border-borde xl:border-t-0 xl:border-l">
        <Acompanantes paciente={p} puedeEditar={puedeEditar} />
        {puedeCitar && <ProximasCitas pacienteId={p.id} tipoDoc={p.tipoDoc} numDoc={p.numDoc} />}
      </div>
      </div>
    </section>
  );
}
