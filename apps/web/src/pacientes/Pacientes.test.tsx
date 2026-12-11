import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { session } from '../lib/api';

const ME = { id: 'u1', usuario: 'adm', nombres: 'Ana', apellidos: 'Admisiones', email: 'a@ips.co' };
const SEDE = {
  sedeId: 'a',
  nombre: 'Sede Centro',
  roles: ['admisionista'],
  permisos: ['paciente.leer', 'paciente.crear', 'paciente.editar', 'admision.gestionar'],
};
const PACIENTE = {
  id: 'p1',
  tipoDoc: 'CC',
  numDoc: '1020304050',
  primerApellido: 'Gómez',
  primerNombre: 'Laura',
  fechaNacimiento: '1990-03-15',
  edad: 36,
  esMenor: false,
  sexoBiologico: 'M',
  regimen: 'contributivo',
  tipoAfiliado: 'cotizante',
  rangoIngreso: 'B',
  eps: { codigo: 'EPS001', nombre: 'EPS Demo' },
  municipio: { codigo: '05001', nombre: 'Medellín', departamentoNombre: 'Antioquia' },
  telefono: '3001234567',
  acompanantes: [],
};

type Handler = (body: unknown, url: string) => { status: number; body?: unknown };

function api(routes: Record<string, Handler | { status: number; body?: unknown }>) {
  const calls: { key: string; url: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input).replace(/^\/api/, '');
      const key = `${init.method ?? 'GET'} ${url.split('?')[0]}`;
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ key, url, body });
      const base: Record<string, Handler | { status: number; body?: unknown }> = {
        'POST /auth/refresh': { status: 200, body: { accessToken: 't', expiresIn: 900, debeCambiarContrasena: false, configurar2fa: false } },
        'GET /auth/me': { status: 200, body: ME },
        'GET /auth/sedes': { status: 200, body: [SEDE] },
        'GET /catalogos/tipo-documento': { status: 200, body: [{ codigo: 'CC', nombre: 'Cédula de ciudadanía' }, { codigo: 'TI', nombre: 'Tarjeta de identidad' }] },
        'GET /catalogos/eps': { status: 200, body: [{ codigo: 'EPS001', nombre: 'EPS Demo' }] },
        'GET /catalogos/divipola': { status: 200, body: [{ codigo: '05001', nombre: 'Medellín', departamentoNombre: 'Antioquia' }] },
        ...routes,
      };
      const route = base[key];
      if (!route) throw new Error(`Unexpected request: ${key}`);
      const r = typeof route === 'function' ? route(body, url) : route;
      return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status });
    }),
  );
  return calls;
}

async function abrirPacientes() {
  window.history.pushState({}, '', '/pacientes');
  render(<App />);
  return screen.findByRole('heading', { name: 'Pacientes' });
}

describe('patients (T9)', () => {
  beforeEach(() => session.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('finds a patient by document and shows the record', async () => {
    const calls = api({ 'GET /pacientes': { status: 200, body: PACIENTE } });
    await abrirPacientes();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Número de documento'), '1020304050');
    await user.click(screen.getByRole('button', { name: /buscar/i }));

    const ficha = await screen.findByRole('region', { name: 'Laura Gómez' });
    expect(within(ficha).getByText('CC 1020304050')).toBeInTheDocument();
    expect(within(ficha).getByRole('heading', { name: 'Datos personales' })).toBeInTheDocument();
    expect(within(ficha).getByRole('heading', { name: 'Afiliación en salud' })).toBeInTheDocument();
    expect(within(ficha).getByRole('heading', { name: 'Contacto' })).toBeInTheDocument();
    expect(within(ficha).getByText('36 años')).toBeInTheDocument();
    expect(within(ficha).getByText('EPS Demo')).toBeInTheDocument();
    expect(within(ficha).getByText('Contributivo · cotizante · rango B')).toBeInTheDocument();
    expect(within(ficha).getByRole('link', { name: 'Editar datos' })).toHaveAttribute('href', '/pacientes/editar?tipoDoc=CC&numDoc=1020304050');
    expect(within(ficha).getByRole('button', { name: 'Registrar admisión' })).toBeEnabled();
    expect(calls.find((c) => c.key === 'GET /pacientes')?.url).toBe('/pacientes?tipoDoc=CC&numDoc=1020304050');
  });

  it('keeps the patient record read-only for staff with only search permission', async () => {
    api({
      'GET /auth/sedes': { status: 200, body: [{ ...SEDE, permisos: ['paciente.leer'] }] },
      'GET /pacientes': { status: 200, body: PACIENTE },
    });
    window.history.pushState({}, '', '/pacientes?tipoDoc=CC&numDoc=1020304050');
    render(<App />);

    const ficha = await screen.findByRole('region', { name: 'Laura Gómez' });
    expect(within(ficha).queryByRole('link', { name: 'Editar datos' })).not.toBeInTheDocument();
    expect(within(ficha).queryByRole('button', { name: 'Registrar admisión' })).not.toBeInTheDocument();
  });

  it('offers to register a patient that is not found, keeping the document', async () => {
    api({ 'GET /pacientes': { status: 404, body: { message: 'Paciente no encontrado.' } } });
    await abrirPacientes();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Número de documento'), '999');
    await user.click(screen.getByRole('button', { name: /buscar/i }));
    expect(await screen.findByRole('heading', { name: 'Paciente no encontrado' })).toBeInTheDocument();
    expect(screen.getByText('No hay un paciente con CC 999.')).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: /registrar paciente/i }));

    expect(await screen.findByRole('heading', { name: 'Registrar paciente' })).toBeInTheDocument();
    expect(screen.getByLabelText('Número de documento')).toHaveValue('999');
  });

  it('registers a patient with the shared rules (companion required for minors)', async () => {
    const calls = api({
      'GET /pacientes': { status: 404, body: { message: 'Paciente no encontrado.' } },
      'POST /pacientes': (body) => ({ status: 201, body: { ...PACIENTE, ...(body as object), id: 'nuevo', edad: 8, esMenor: true } }),
    });
    window.history.pushState({}, '', '/pacientes/nuevo?tipoDoc=TI&numDoc=555');
    render(<App />);
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: 'Registrar paciente' });
    expect(screen.getByLabelText('Nombre del acompañante')).not.toBeRequired();

    await user.type(screen.getByLabelText('Primer apellido'), 'Ríos');
    await user.type(screen.getByLabelText('Segundo apellido'), 'Cano');
    await user.type(screen.getByLabelText('Primer nombre'), 'Mateo');
    await user.type(screen.getByLabelText('Fecha de nacimiento'), '2018-04-10');
    expect(screen.getByLabelText('Nombre del acompañante')).toBeRequired();
    await user.selectOptions(screen.getByLabelText('Sexo biológico'), 'H');
    await user.selectOptions(screen.getByLabelText('Régimen'), 'subsidiado');
    expect(screen.getByLabelText('EPS')).toBeRequired();
    await user.type(screen.getByLabelText('EPS'), 'demo');
    await user.click(await screen.findByRole('option', { name: /EPS Demo/ }));
    await user.selectOptions(screen.getByLabelText('Pertenencia étnica'), 'ninguna');
    await user.selectOptions(screen.getByLabelText('Discapacidad'), 'ninguna');
    await user.type(screen.getByLabelText('Municipio'), 'Mede');
    await user.click(await screen.findByRole('option', { name: /Medellín/ }));
    await user.selectOptions(screen.getByLabelText('Zona'), 'U');
    await user.click(screen.getByLabelText(/autoriza el tratamiento de sus datos/i));

    await user.click(screen.getByRole('button', { name: /guardar paciente/i }));
    expect(await screen.findByText('Los menores de 18 años requieren acompañante.')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Acompañante' })).toHaveFocus();
    expect(calls.some((c) => c.key === 'POST /pacientes')).toBe(false);

    await user.type(screen.getByLabelText('Nombre del acompañante'), 'Rosa Ríos');
    await user.type(screen.getByLabelText('Parentesco'), 'madre');
    await user.type(screen.getByLabelText('Teléfono del acompañante'), '3007654321');
    await user.click(screen.getByRole('button', { name: /guardar paciente/i }));

    expect(await screen.findByRole('region', { name: 'Mateo Ríos Cano' })).toBeInTheDocument();
    const enviado = calls.find((c) => c.key === 'POST /pacientes')!.body as Record<string, unknown>;
    expect(enviado).toMatchObject({
      tipoDoc: 'TI',
      numDoc: '555',
      primerApellido: 'Ríos',
      segundoApellido: 'Cano',
      primerNombre: 'Mateo',
      municipioDivipola: '05001',
      autorizaTratamientoDatos: true,
      acompanantes: [{ nombre: 'Rosa Ríos', parentesco: 'madre', telefono: '3007654321' }],
    });
  });

  it('marks required controls and takes the user to the first invalid field', async () => {
    const calls = api({});
    window.history.pushState({}, '', '/pacientes/nuevo');
    render(<App />);
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: 'Registrar paciente' });

    const documento = screen.getByLabelText('Número de documento');
    expect(documento).toBeRequired();
    expect(screen.getByRole('combobox', { name: 'Municipio' })).toBeRequired();
    expect(screen.getByLabelText('Correo electrónico')).not.toBeRequired();
    expect(screen.getByRole('checkbox', { name: /autoriza el tratamiento de sus datos/i })).toBeRequired();

    await user.click(screen.getByRole('button', { name: 'Guardar paciente' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Revise los campos marcados antes de guardar.');
    expect(documento).toHaveAttribute('aria-invalid', 'true');
    expect(documento).toHaveAccessibleDescription('Obligatorio.');
    expect(documento).toHaveFocus();
    expect(calls.some((c) => c.key === 'POST /pacientes')).toBe(false);
  });

  it('edits a patient, sending only the fields that changed', async () => {
    const calls = api({
      'GET /pacientes': { status: 200, body: PACIENTE },
      'PATCH /pacientes/p1': (body) => ({ status: 200, body: { ...PACIENTE, ...(body as object) } }),
    });
    await abrirPacientes();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Número de documento'), '1020304050');
    await user.click(screen.getByRole('button', { name: /buscar/i }));
    await user.click(await screen.findByRole('link', { name: /editar datos/i }));

    await screen.findByRole('heading', { name: 'Editar paciente' });
    expect(screen.getByLabelText('Primer nombre')).toHaveValue('Laura');
    await user.clear(screen.getByLabelText('Teléfono'));
    await user.type(screen.getByLabelText('Teléfono'), '3110000000');
    await user.click(screen.getByRole('button', { name: /guardar cambios/i }));

    const ficha = await screen.findByRole('region', { name: 'Laura Gómez' });
    expect(within(ficha).getByText('3110000000')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'PATCH /pacientes/p1')?.body).toEqual({ telefono: '3110000000' });
  });

  it('shows the API message when the document already exists', async () => {
    api({ 'POST /pacientes': { status: 409, body: { message: 'Ya existe un paciente con ese documento.' } } });
    window.history.pushState({}, '', '/pacientes/nuevo?tipoDoc=CC&numDoc=1234');
    render(<App />);
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: 'Registrar paciente' });
    await user.type(screen.getByLabelText('Primer apellido'), 'Paz');
    await user.type(screen.getByLabelText('Primer nombre'), 'Ana');
    await user.type(screen.getByLabelText('Fecha de nacimiento'), '1990-01-01');
    await user.selectOptions(screen.getByLabelText('Sexo biológico'), 'M');
    await user.selectOptions(screen.getByLabelText('Régimen'), 'no_asegurado');
    await user.selectOptions(screen.getByLabelText('Pertenencia étnica'), 'ninguna');
    await user.selectOptions(screen.getByLabelText('Discapacidad'), 'ninguna');
    await user.type(screen.getByLabelText('Municipio'), 'Mede');
    await user.click(await screen.findByRole('option', { name: /Medellín/ }));
    await user.selectOptions(screen.getByLabelText('Zona'), 'U');
    await user.click(screen.getByLabelText(/autoriza el tratamiento de sus datos/i));
    await user.click(screen.getByRole('button', { name: /guardar paciente/i }));

    const aviso = await screen.findByText('Ya existe un paciente con ese documento.');
    expect(aviso.closest('[data-sonner-toast]')).toHaveAttribute('data-type', 'error');
  });
});
