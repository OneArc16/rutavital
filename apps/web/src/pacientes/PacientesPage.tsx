import { LoaderCircle, Search, UserPlus, Users } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useRegistrarAdmision } from '../admisiones/admision';
import { usePermisos } from '../app/modulos';
import { Alert, Button, Field, Select } from '../components/ui';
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
    <section className="max-w-4xl">
      <h1 className="mb-5 flex items-center gap-2 text-xl font-semibold">
        <Users aria-hidden className="size-5 text-primario" /> Pacientes
      </h1>

      <form onSubmit={buscar} role="search" className="mb-6 flex flex-wrap items-end gap-3">
        <Select label="Tipo de documento" value={tipo} onChange={(e) => setTipo(e.target.value)}>
          {(tipos.data ?? [{ codigo: tipo, nombre: tipo }]).map((t) => (
            <option key={t.codigo} value={t.codigo}>
              {t.codigo} · {t.nombre}
            </option>
          ))}
        </Select>
        <div className="min-w-56 flex-1">
          <Field label="Número de documento" value={numero} onChange={(e) => setNumero(e.target.value)} autoComplete="off" autoFocus />
        </div>
        <Button type="submit" cargando={isFetching}>
          <Search aria-hidden className="size-4" /> Buscar
        </Button>
      </form>

      {isFetching && !paciente && <LoaderCircle aria-label="Buscando paciente" className="size-6 animate-spin text-primario" />}
      {error && <Alert tono="error">{error.message}</Alert>}
      {paciente === null && (
        <div className="flex flex-wrap items-center gap-3 rounded-control border border-borde bg-superficie px-4 py-3">
          <p className="text-texto-suave">
            No hay un paciente con {tipoDoc} {numDoc}.
          </p>
          {permisos.has('paciente.crear') && (
            <Button variant="contorno" onClick={() => navigate(`/pacientes/nuevo?${documentoQuery(tipoDoc, numDoc)}`)}>
              <UserPlus aria-hidden className="size-4" /> Registrar paciente
            </Button>
          )}
        </div>
      )}
      {paciente && (
        <FichaPaciente paciente={paciente} puedeEditar={permisos.has('paciente.editar')} puedeAdmitir={permisos.has('admision.gestionar')} />
      )}
    </section>
  );
}

function FichaPaciente({ paciente: p, puedeEditar, puedeAdmitir }: { paciente: Paciente; puedeEditar: boolean; puedeAdmitir: boolean }) {
  const id = useId();
  const registrar = useRegistrarAdmision();
  const datos: [string, string][] = [
    ['Edad', p.edad === 1 ? '1 año' : `${p.edad} años`],
    ['Fecha de nacimiento', p.fechaNacimiento],
    ['Sexo biológico', SEXO_ETIQUETA[p.sexoBiologico]],
    ['Afiliación', afiliacion(p)],
    ['EPS', p.eps?.nombre ?? 'Sin EPS'],
    ['Municipio', `${p.municipio.nombre} (${p.municipio.departamentoNombre})${p.zona ? ` · ${ZONA_ETIQUETA[p.zona]}` : ''}`],
    ['Teléfono', p.telefono ?? '—'],
    ['Correo', p.email ?? '—'],
    ['Dirección', p.direccion ?? '—'],
  ];
  return (
    <section aria-labelledby={id} className="rounded-control border border-borde bg-superficie">
      <header className="flex flex-wrap items-baseline gap-3 border-b border-borde px-4 py-3">
        <h2 id={id} className="text-lg font-semibold">
          {p.nombres} {p.apellidos}
        </h2>
        <span className="text-sm text-texto-suave">
          {p.tipoDoc} {p.numDoc}
        </span>
        {puedeEditar && (
          <Link
            to={`/pacientes/editar?${documentoQuery(p.tipoDoc, p.numDoc)}`}
            className="ml-auto rounded-control px-3 py-2 text-sm font-medium text-primario hover:bg-primario-tenue"
          >
            Editar datos
          </Link>
        )}
        {puedeAdmitir && (
          <Button className={puedeEditar ? '' : 'ml-auto'} onClick={() => registrar.mutate(p.id)} cargando={registrar.isPending}>
            Registrar admisión
          </Button>
        )}
      </header>
      {registrar.error && (
        <div className="px-4 pt-3">
          <Alert tono="error">{registrar.error.message}</Alert>
        </div>
      )}
      <dl className="grid gap-x-6 gap-y-3 px-4 py-4 text-sm sm:grid-cols-2">
        {datos.map(([etiqueta, valor]) => (
          <div key={etiqueta}>
            <dt className="text-texto-suave">{etiqueta}</dt>
            <dd className="font-medium">{valor}</dd>
          </div>
        ))}
      </dl>
      {p.acompanantes.length > 0 && (
        <div className="border-t border-borde px-4 py-3 text-sm">
          <h3 className="mb-1 font-medium">Acompañantes</h3>
          <ul>
            {p.acompanantes.map((a) => (
              <li key={a.id ?? a.nombre}>
                {a.nombre} ({a.parentesco}) · {a.telefono}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
