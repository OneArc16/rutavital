import { useQueryClient } from '@tanstack/react-query';
import {
  actualizarPacienteSchema,
  crearPacienteSchema,
  DISCAPACIDAD,
  esFechaValida,
  esMenorDeEdad,
  ETNIA,
  hoyEnBogota,
  IDENTIDAD_GENERO,
  MENSAJES_PACIENTE,
  RANGO_INGRESO,
  REGIMEN,
  SEXO_BIOLOGICO,
  TIPO_AFILIADO,
  ZONA,
} from '@rutavital/shared';
import { LoaderCircle, Users } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import type { z } from 'zod';
import { Alert, Button, Field, Select } from '../components/ui';
import { api } from '../lib/api';
import { ComboEps } from './ComboEps';
import { ComboMunicipio } from './ComboMunicipio';
import './PacienteFormPage.css';
import {
  clavePaciente,
  DISCAPACIDAD_ETIQUETA,
  documentoQuery,
  ETNIA_ETIQUETA,
  IDENTIDAD_ETIQUETA,
  REGIMEN_ETIQUETA,
  SEXO_ETIQUETA,
  TIPO_AFILIADO_ETIQUETA,
  useCatalogo,
  useEps,
  usePacientePorDocumento,
  ZONA_ETIQUETA,
  type Paciente,
} from './paciente';

/** Every input is a string; the payload maps empty strings to "not given". */
const CAMPOS = [
  'tipoDoc',
  'numDoc',
  'primerApellido',
  'segundoApellido',
  'primerNombre',
  'segundoNombre',
  'fechaNacimiento',
  'sexoBiologico',
  'identidadGenero',
  'regimen',
  'tipoAfiliado',
  'rangoIngreso',
  'epsCodigo',
  'etnia',
  'discapacidad',
  'municipioDivipola',
  'zona',
  'telefono',
  'email',
  'direccion',
] as const;
type Campo = (typeof CAMPOS)[number];
type Valores = Record<Campo | 'acNombre' | 'acParentesco' | 'acTelefono' | 'acDocumento', string> & { autoriza: boolean };
type Errores = Partial<Record<keyof Valores | 'acompanantes', string>>;

const OPCIONALES = new Set<Campo>(['segundoApellido', 'segundoNombre', 'identidadGenero', 'tipoAfiliado', 'rangoIngreso', 'epsCodigo', 'telefono', 'email', 'direccion']);
const OBLIGATORIOS = new Set<keyof Valores>(CAMPOS.filter((campo) => !OPCIONALES.has(campo)));

function valoresDe(p: Paciente | undefined, tipoDoc: string, numDoc: string): Valores {
  return {
    tipoDoc: p?.tipoDoc ?? (tipoDoc || 'CC'),
    numDoc: p?.numDoc ?? numDoc,
    primerApellido: p?.primerApellido ?? '',
    segundoApellido: p?.segundoApellido ?? '',
    primerNombre: p?.primerNombre ?? '',
    segundoNombre: p?.segundoNombre ?? '',
    fechaNacimiento: p?.fechaNacimiento.slice(0, 10) ?? '',
    sexoBiologico: p?.sexoBiologico ?? '',
    identidadGenero: p?.identidadGenero ?? '',
    regimen: p?.regimen ?? '',
    tipoAfiliado: p?.tipoAfiliado ?? '',
    rangoIngreso: p?.rangoIngreso ?? '',
    epsCodigo: p?.eps?.codigo ?? '',
    etnia: p?.etnia ?? '',
    discapacidad: p?.discapacidad ?? '',
    municipioDivipola: p?.municipio.codigo ?? '',
    zona: p?.zona ?? '',
    telefono: p?.telefono ?? '',
    email: p?.email ?? '',
    direccion: p?.direccion ?? '',
    autoriza: false,
    acNombre: '',
    acParentesco: '',
    acTelefono: '',
    acDocumento: '',
  };
}

/** Administrative fields as the API expects them; `vacio` is what an empty optional becomes. */
function datos(v: Valores, vacio: undefined | null): Record<Campo, string | undefined | null> {
  const r = {} as Record<Campo, string | undefined | null>;
  for (const c of CAMPOS) {
    const t = v[c].trim();
    r[c] = t === '' ? (OPCIONALES.has(c) ? vacio : undefined) : t;
  }
  // Affiliate type and income range only matter in the contributory regime; no EPS when uninsured.
  if (v.regimen !== 'contributivo') r.tipoAfiliado = r.rangoIngreso = vacio;
  if (v.regimen === 'no_asegurado') r.epsCodigo = vacio;
  return r;
}

function acompanantes(v: Valores) {
  const ac = { nombre: v.acNombre, parentesco: v.acParentesco, telefono: v.acTelefono, documento: v.acDocumento.trim() || undefined };
  return [v.acNombre, v.acParentesco, v.acTelefono, v.acDocumento].some((x) => x.trim()) ? [ac] : [];
}

const CAMPO_ACOMPANANTE: Record<string, keyof Valores> = {
  nombre: 'acNombre',
  parentesco: 'acParentesco',
  telefono: 'acTelefono',
  documento: 'acDocumento',
};
const PROPIOS = new Set<string>(Object.values(MENSAJES_PACIENTE));

/** Spanish messages for the shared schema's issues: the rule's own text, or a plain one by field. */
function errores(issues: z.core.$ZodIssue[], v: Valores): Errores {
  const r: Errores = {};
  for (const i of issues) {
    const [raiz, indice, sub] = i.path.map(String);
    const campo: keyof Errores =
      raiz === 'autorizaTratamientoDatos'
        ? 'autoriza'
        : raiz === 'acompanantes' && indice !== undefined && sub
          ? CAMPO_ACOMPANANTE[sub]
          : (raiz as keyof Errores);
    if (r[campo]) continue;
    const valor = campo in v ? v[campo as keyof Valores] : '';
    r[campo] = PROPIOS.has(i.message) ? i.message : valor === '' ? 'Obligatorio.' : 'Valor no válido.';
  }
  return r;
}

export function PacienteFormPage({ modo }: { modo: 'nuevo' | 'editar' }) {
  const [params] = useSearchParams();
  const tipoDoc = params.get('tipoDoc') ?? '';
  const numDoc = params.get('numDoc') ?? '';
  const actual = usePacientePorDocumento(modo === 'editar' ? tipoDoc : '', modo === 'editar' ? numDoc : '');

  if (modo === 'editar') {
    if (actual.isPending) return <LoaderCircle aria-label="Cargando paciente" className="size-6 animate-spin text-primario" />;
    if (!actual.data) return <Alert tono="error">{actual.error?.message ?? 'Paciente no encontrado.'}</Alert>;
  }
  return <FormularioPaciente key={actual.data?.id ?? 'nuevo'} paciente={actual.data ?? undefined} tipoDoc={tipoDoc} numDoc={numDoc} />;
}

function FormularioPaciente({ paciente, tipoDoc, numDoc }: { paciente?: Paciente; tipoDoc: string; numDoc: string }) {
  const editar = paciente !== undefined;
  const [inicial] = useState(() => valoresDe(paciente, tipoDoc, numDoc));
  const [v, setV] = useState(inicial);
  const [errs, setErrs] = useState<Errores>({});
  const [fallo, setFallo] = useState<string>();
  const [guardando, setGuardando] = useState(false);
  const formulario = useRef<HTMLFormElement>(null);
  const idAutorizacion = useId();
  const tipos = useCatalogo('tipo-documento');
  const eps = useEps(v.regimen);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  // When editing, the patient's current EPS stays selectable even if it is not listed for the regime.
  const actualEps = paciente?.eps && v.epsCodigo === paciente.eps.codigo ? paciente.eps : null;
  const opcionesEps = [...(eps.data ?? []), ...(actualEps && !eps.data?.some((x) => x.codigo === actualEps.codigo) ? [actualEps] : [])];

  const tieneErrores = Object.keys(errs).length > 0;
  const requiereAcompanante = !editar && (
    (esFechaValida(v.fechaNacimiento) && esMenorDeEdad(v.fechaNacimiento)) || acompanantes(v).length > 0
  );

  useEffect(() => {
    if (tieneErrores) formulario.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errs, tieneErrores]);

  const set = (campo: keyof Valores, valor: string | boolean) => setV((prev) => ({ ...prev, [campo]: valor }));
  const texto = (campo: keyof Valores) => ({
    value: v[campo] as string,
    onChange: (e: { target: { value: string } }) => set(campo, e.target.value),
    error: errs[campo],
    required: OBLIGATORIOS.has(campo)
      || (campo === 'epsCodigo' && v.regimen !== '' && v.regimen !== 'no_asegurado')
      || (requiereAcompanante && (campo === 'acNombre' || campo === 'acParentesco' || campo === 'acTelefono')),
  });

  function cuerpo(): { ok: true; datos: object } | { ok: false; errores: Errores } {
    if (!editar) {
      const r = crearPacienteSchema.safeParse({ ...datos(v, undefined), autorizaTratamientoDatos: v.autoriza, acompanantes: acompanantes(v) });
      return r.success ? { ok: true, datos: r.data } : { ok: false, errores: errores(r.error.issues, v) };
    }
    // Edition sends only what changed; a cleared optional field becomes null.
    const antes = datos(inicial, null);
    const ahora = datos(v, null);
    const cambios = Object.fromEntries(CAMPOS.filter((c) => ahora[c] !== antes[c]).map((c) => [c, ahora[c]]));
    if (Object.keys(cambios).length === 0) return { ok: false, errores: {} };
    const r = actualizarPacienteSchema.safeParse(cambios);
    return r.success ? { ok: true, datos: cambios } : { ok: false, errores: errores(r.error.issues, v) };
  }

  async function guardar(e: FormEvent) {
    e.preventDefault();
    setFallo(undefined);
    const c = cuerpo();
    if (!c.ok) {
      setErrs(c.errores);
      if (Object.keys(c.errores).length === 0) setFallo('No hay cambios para guardar.');
      return;
    }
    setErrs({});
    setGuardando(true);
    try {
      const guardado = editar
        ? await api.patch<Paciente>(`/pacientes/${paciente.id}`, c.datos)
        : await api.post<Paciente>('/pacientes', c.datos);
      queryClient.setQueryData(clavePaciente(guardado.tipoDoc, guardado.numDoc), guardado);
      navigate(`/pacientes?${documentoQuery(guardado.tipoDoc, guardado.numDoc)}`);
    } catch (error) {
      setFallo(error instanceof Error ? error.message : 'No se pudo guardar.');
      setGuardando(false);
    }
  }

  const opciones = <T extends string>(valores: readonly T[], etiquetas: Record<T, string>, vacio = 'Seleccione…') => (
    <>
      <option value="">{vacio}</option>
      {valores.map((x) => (
        <option key={x} value={x}>
          {etiquetas[x]}
        </option>
      ))}
    </>
  );

  return (
    <section aria-labelledby="paciente-form-titulo" className="mx-auto w-full max-w-5xl space-y-6">
      <header className="flex items-start gap-4 rounded-2xl border border-borde bg-superficie p-5 shadow-sm sm:p-6">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primario-tenue text-primario">
          <Users aria-hidden className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="mb-1 text-sm font-medium text-primario">Pacientes</p>
          <h1 id="paciente-form-titulo" className="text-2xl font-semibold tracking-tight sm:text-3xl">
            {editar ? 'Editar paciente' : 'Registrar paciente'}
          </h1>
          <p className="mt-1 text-sm text-texto-suave">Los campos marcados con un asterisco son obligatorios.</p>
        </div>
      </header>
      <form ref={formulario} onSubmit={guardar} noValidate className="patient-intake flex flex-col gap-6">
        <Grupo titulo="Identificación">
          <Select label="Tipo de documento" {...texto('tipoDoc')}>
            {(tipos.data ?? [{ codigo: v.tipoDoc, nombre: v.tipoDoc }]).map((t) => (
              <option key={t.codigo} value={t.codigo}>
                {t.codigo} · {t.nombre}
              </option>
            ))}
          </Select>
          <Field label="Número de documento" autoComplete="off" {...texto('numDoc')} />
          {/* Res. 866 de 2021: primer apellido, segundo apellido, primer nombre, segundo nombre. */}
          <Field label="Primer apellido" autoComplete="off" maxLength={60} {...texto('primerApellido')} />
          <Field label="Segundo apellido" autoComplete="off" maxLength={60} {...texto('segundoApellido')} />
          <Field label="Primer nombre" autoComplete="off" maxLength={60} {...texto('primerNombre')} />
          <Field label="Segundo nombre" autoComplete="off" maxLength={60} {...texto('segundoNombre')} />
          <Field label="Fecha de nacimiento" type="date" max={hoyEnBogota()} {...texto('fechaNacimiento')} />
          <Select label="Sexo biológico" {...texto('sexoBiologico')}>
            {opciones(SEXO_BIOLOGICO, SEXO_ETIQUETA)}
          </Select>
          <Select label="Identidad de género" {...texto('identidadGenero')}>
            {opciones(IDENTIDAD_GENERO, IDENTIDAD_ETIQUETA, 'Sin dato')}
          </Select>
          <Select label="Pertenencia étnica" {...texto('etnia')}>
            {opciones(ETNIA, ETNIA_ETIQUETA)}
          </Select>
          <Select label="Discapacidad" {...texto('discapacidad')}>
            {opciones(DISCAPACIDAD, DISCAPACIDAD_ETIQUETA)}
          </Select>
        </Grupo>

        <Grupo titulo="Afiliación">
          <Select
            label="Régimen"
            {...texto('regimen')}
            // Each regime has its own EPS codes: a choice made for another regime no longer applies.
            onChange={(e) => setV((prev) => ({ ...prev, regimen: e.target.value, epsCodigo: '' }))}
          >
            {opciones(REGIMEN, REGIMEN_ETIQUETA)}
          </Select>
          {v.regimen !== 'no_asegurado' && (
            <ComboEps
              key={v.regimen}
              opciones={opcionesEps}
              inicial={actualEps}
              onChange={(codigo) => set('epsCodigo', codigo)}
              required={texto('epsCodigo').required}
              error={errs.epsCodigo}
            />
          )}
          {v.regimen === 'contributivo' && (
            <>
              <Select label="Tipo de afiliado" {...texto('tipoAfiliado')}>
                {opciones(TIPO_AFILIADO, TIPO_AFILIADO_ETIQUETA, 'Sin dato')}
              </Select>
              <Select label="Rango de ingreso" {...texto('rangoIngreso')}>
                {opciones(RANGO_INGRESO, { A: 'A', B: 'B', C: 'C' }, 'Sin dato')}
              </Select>
            </>
          )}
        </Grupo>

        <Grupo titulo="Residencia y contacto">
          <ComboMunicipio
            inicial={paciente?.municipio}
            onChange={(codigo) => set('municipioDivipola', codigo)}
            error={errs.municipioDivipola}
          />
          <Select label="Zona" {...texto('zona')}>
            {opciones(ZONA, ZONA_ETIQUETA)}
          </Select>
          <Field label="Teléfono" type="tel" autoComplete="off" {...texto('telefono')} />
          <Field label="Correo electrónico" type="email" autoComplete="off" {...texto('email')} />
          <Field label="Dirección" autoComplete="off" {...texto('direccion')} />
        </Grupo>

        {!editar && (
          <>
            <Grupo titulo="Acompañante" ayuda="Obligatorio para menores de 18 años." error={errs.acompanantes}>
              <Field label="Nombre del acompañante" autoComplete="off" {...texto('acNombre')} />
              <Field label="Parentesco" autoComplete="off" {...texto('acParentesco')} />
              <Field label="Teléfono del acompañante" type="tel" autoComplete="off" {...texto('acTelefono')} />
              <Field label="Documento del acompañante" autoComplete="off" {...texto('acDocumento')} />
            </Grupo>
            <div className="rounded-2xl border border-borde bg-superficie px-4 py-4 sm:px-5">
              <label className="flex items-start gap-3 text-sm font-medium">
                <input
                  type="checkbox"
                  required
                  checked={v.autoriza}
                  onChange={(e) => set('autoriza', e.target.checked)}
                  aria-invalid={errs.autoriza ? true : undefined}
                  aria-describedby={errs.autoriza ? idAutorizacion : undefined}
                  className="mt-0.5 size-4 shrink-0 accent-primario"
                />
                <span>
                  El paciente autoriza el tratamiento de sus datos personales (Ley 1581 de 2012).
                  <span aria-hidden className="text-peligro"> *</span>
                </span>
              </label>
              {errs.autoriza && <p id={idAutorizacion} className="mt-2 text-sm text-peligro">{errs.autoriza}</p>}
            </div>
          </>
        )}

        <div className="space-y-3 rounded-2xl border border-borde bg-superficie p-4 shadow-sm sm:p-5">
          {tieneErrores && <Alert tono="error">Revise los campos marcados antes de guardar.</Alert>}
          {fallo && <Alert tono="error">{fallo}</Alert>}
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button type="submit" cargando={guardando}>
              {editar ? 'Guardar cambios' : 'Guardar paciente'}
            </Button>
            <Button type="button" variant="fantasma" onClick={() => navigate(-1)}>
              Cancelar
            </Button>
          </div>
        </div>
      </form>
    </section>
  );
}

function Grupo({ titulo, ayuda, error, children }: { titulo: string; ayuda?: string; error?: string; children: ReactNode }) {
  const id = useId();
  const descripcion = [error && `${id}-error`, ayuda && `${id}-ayuda`].filter(Boolean).join(' ') || undefined;
  return (
    <fieldset
      aria-invalid={error ? true : undefined}
      aria-describedby={descripcion}
      tabIndex={error ? -1 : undefined}
      className="min-w-0 rounded-2xl border border-borde bg-superficie px-4 pt-2 pb-5 shadow-sm sm:px-5"
    >
      <legend className="rounded-lg bg-primario-tenue px-2.5 py-1 text-sm font-semibold text-primario">{titulo}</legend>
      {ayuda && <p id={`${id}-ayuda`} className="mb-3 text-sm text-texto-suave">{ayuda}</p>}
      {error && <p id={`${id}-error`} className="mb-3 rounded-control border-l-2 border-peligro bg-fondo px-3 py-2 text-sm text-texto">{error}</p>}
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}
