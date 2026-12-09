import { useQueryClient } from '@tanstack/react-query';
import {
  actualizarPacienteSchema,
  crearPacienteSchema,
  DISCAPACIDAD,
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
import { LoaderCircle } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import type { z } from 'zod';
import { Alert, Button, Field, Select } from '../components/ui';
import { api } from '../lib/api';
import { ComboMunicipio } from './ComboMunicipio';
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
  usePacientePorDocumento,
  ZONA_ETIQUETA,
  type Paciente,
} from './paciente';

/** Every input is a string; the payload maps empty strings to "not given". */
const CAMPOS = [
  'tipoDoc',
  'numDoc',
  'nombres',
  'apellidos',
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

const OPCIONALES = new Set<Campo>(['identidadGenero', 'tipoAfiliado', 'rangoIngreso', 'epsCodigo', 'telefono', 'email', 'direccion']);

function valoresDe(p: Paciente | undefined, tipoDoc: string, numDoc: string): Valores {
  return {
    tipoDoc: p?.tipoDoc ?? (tipoDoc || 'CC'),
    numDoc: p?.numDoc ?? numDoc,
    nombres: p?.nombres ?? '',
    apellidos: p?.apellidos ?? '',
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
  const tipos = useCatalogo('tipo-documento');
  const eps = useCatalogo('eps');
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const set = (campo: keyof Valores, valor: string | boolean) => setV((prev) => ({ ...prev, [campo]: valor }));
  const texto = (campo: keyof Valores) => ({
    value: v[campo] as string,
    onChange: (e: { target: { value: string } }) => set(campo, e.target.value),
    error: errs[campo],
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
    <section className="max-w-4xl">
      <h1 className="mb-5 text-xl font-semibold">{editar ? 'Editar paciente' : 'Registrar paciente'}</h1>
      <form onSubmit={guardar} noValidate className="flex flex-col gap-6">
        <Grupo titulo="Identificación">
          <Select label="Tipo de documento" {...texto('tipoDoc')}>
            {(tipos.data ?? [{ codigo: v.tipoDoc, nombre: v.tipoDoc }]).map((t) => (
              <option key={t.codigo} value={t.codigo}>
                {t.codigo} · {t.nombre}
              </option>
            ))}
          </Select>
          <Field label="Número de documento" autoComplete="off" {...texto('numDoc')} />
          <Field label="Nombres" autoComplete="off" {...texto('nombres')} />
          <Field label="Apellidos" autoComplete="off" {...texto('apellidos')} />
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
          <Select label="Régimen" {...texto('regimen')}>
            {opciones(REGIMEN, REGIMEN_ETIQUETA)}
          </Select>
          {v.regimen !== 'no_asegurado' && (
            <Select label="EPS" {...texto('epsCodigo')}>
              <option value="">Seleccione…</option>
              {eps.data?.map((x) => (
                <option key={x.codigo} value={x.codigo}>
                  {x.nombre}
                </option>
              ))}
            </Select>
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
            <Grupo titulo="Acompañante" ayuda="Obligatorio para menores de 18 años.">
              <Field label="Nombre del acompañante" autoComplete="off" {...texto('acNombre')} />
              <Field label="Parentesco" autoComplete="off" {...texto('acParentesco')} />
              <Field label="Teléfono del acompañante" type="tel" autoComplete="off" {...texto('acTelefono')} />
              <Field label="Documento del acompañante" autoComplete="off" {...texto('acDocumento')} />
              {errs.acompanantes && <p className="text-sm text-peligro sm:col-span-2">{errs.acompanantes}</p>}
            </Grupo>
            <div className="flex flex-col gap-1">
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={v.autoriza}
                  onChange={(e) => set('autoriza', e.target.checked)}
                  aria-invalid={errs.autoriza ? true : undefined}
                  className="mt-0.5 size-4"
                />
                El paciente autoriza el tratamiento de sus datos personales (Ley 1581 de 2012).
              </label>
              {errs.autoriza && <p className="text-sm text-peligro">{errs.autoriza}</p>}
            </div>
          </>
        )}

        {fallo && <Alert tono="error">{fallo}</Alert>}
        <div className="flex gap-3">
          <Button type="submit" cargando={guardando}>
            {editar ? 'Guardar cambios' : 'Guardar paciente'}
          </Button>
          <Button type="button" variant="fantasma" onClick={() => navigate(-1)}>
            Cancelar
          </Button>
        </div>
      </form>
    </section>
  );
}

function Grupo({ titulo, ayuda, children }: { titulo: string; ayuda?: string; children: ReactNode }) {
  return (
    <fieldset className="rounded-control border border-borde bg-superficie px-4 pb-4">
      <legend className="px-1 text-sm font-semibold">{titulo}</legend>
      {ayuda && <p className="mb-2 text-sm text-texto-suave">{ayuda}</p>}
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}
