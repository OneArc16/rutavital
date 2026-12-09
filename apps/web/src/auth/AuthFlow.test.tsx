import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { session } from '../lib/api';

type Reply = { status: number; body?: unknown };
type Routes = Record<string, Reply | ((body: unknown) => Reply)>;

const SEDE_A = { sedeId: 'a', nombre: 'Sede Centro', roles: ['admisionista'], permisos: ['paciente.crear'] };
const SEDE_B = { sedeId: 'b', nombre: 'Sede Norte', roles: ['medico'], permisos: ['hc.leer'] };
const ME = { id: 'u1', usuario: 'mgarcia', nombres: 'María', apellidos: 'García', email: 'm@ips.co' };
const sesion = (extra: object = {}) => ({
  status: 200,
  body: { accessToken: 'tok', expiresIn: 900, debeCambiarContrasena: false, configurar2fa: false, ...extra },
});

/** Routes are "METHOD /path" (without /api). Unknown routes fail the test loudly. */
function api(routes: Routes) {
  const calls: { key: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const key = `${init.method ?? 'GET'} ${String(input).replace(/^\/api/, '')}`;
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ key, body });
      const route = routes[key];
      if (!route) throw new Error(`Unexpected request: ${key}`);
      const reply = typeof route === 'function' ? route(body) : route;
      return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), { status: reply.status });
    }),
  );
  return calls;
}

const sinSesion = { 'POST /auth/refresh': { status: 401, body: { message: 'La sesión expiró.' } } };
const entrar = { 'GET /auth/me': { status: 200, body: ME }, 'GET /auth/sedes': { status: 200, body: [SEDE_A] } };

async function iniciarSesion(usuario = 'mgarcia', clave = 'Clave-Segura-2026!') {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText('Usuario'), usuario);
  await user.type(screen.getByLabelText('Contraseña'), clave);
  await user.click(screen.getByRole('button', { name: /ingresar/i }));
  return user;
}

describe('sign-in flow (S4, S5)', () => {
  beforeEach(() => session.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('signs in and opens the only sede directly', async () => {
    api({ ...sinSesion, 'POST /auth/login': sesion(), ...entrar });
    render(<App />);
    await iniciarSesion();

    expect(await screen.findByText(/María García/)).toBeInTheDocument();
    expect(screen.getAllByText('Sede Centro').length).toBeGreaterThan(0);
    expect(session.accessToken()).toBe('tok');
    expect(session.sede()).toBe('a');
  });

  it('shows the generic error from the API and keeps the user on the form', async () => {
    api({ ...sinSesion, 'POST /auth/login': { status: 401, body: { message: 'Usuario o contraseña incorrectos.' } } });
    render(<App />);
    await iniciarSesion();

    expect(await screen.findByRole('alert')).toHaveTextContent('Usuario o contraseña incorrectos.');
    expect(screen.getByLabelText('Usuario')).toHaveValue('mgarcia');
  });

  it('asks for the 2FA code when the account has it', async () => {
    const calls = api({
      ...sinSesion,
      'POST /auth/login': { status: 200, body: { requiere2fa: true, desafio: 'd1', expiresIn: 300 } },
      'POST /auth/login/2fa': sesion(),
      ...entrar,
    });
    render(<App />);
    const user = await iniciarSesion();

    await user.type(await screen.findByLabelText('Código de verificación'), '123456');
    await user.click(screen.getByRole('button', { name: /verificar/i }));

    expect(await screen.findByText(/María García/)).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /auth/login/2fa')?.body).toEqual({ desafio: 'd1', codigo: '123456' });
  });

  it('forces a password change, checking the policy before calling the API', async () => {
    const calls = api({
      ...sinSesion,
      'POST /auth/login': sesion({ debeCambiarContrasena: true }),
      'POST /auth/change-password': { status: 204 },
    });
    render(<App />);
    const user = await iniciarSesion('mgarcia', 'Temporal-123456');

    await user.type(await screen.findByLabelText('Contraseña actual'), 'Temporal-123456');
    await user.type(screen.getByLabelText('Nueva contraseña'), 'corta');
    await user.type(screen.getByLabelText('Confirmar nueva contraseña'), 'corta');
    await user.click(screen.getByRole('button', { name: /cambiar contraseña/i }));
    expect(await screen.findByText('La contraseña debe tener al menos 8 caracteres.')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /auth/change-password')).toBe(false);

    await user.clear(screen.getByLabelText('Nueva contraseña'));
    await user.type(screen.getByLabelText('Nueva contraseña'), 'Rio-Cauca-azul-2026');
    await user.clear(screen.getByLabelText('Confirmar nueva contraseña'));
    await user.type(screen.getByLabelText('Confirmar nueva contraseña'), 'Rio-Cauca-azul-2026');
    await user.click(screen.getByRole('button', { name: /cambiar contraseña/i }));

    expect(await screen.findByText('Contraseña actualizada. Ingrese con la nueva contraseña.')).toBeInTheDocument();
    expect(screen.getByLabelText('Usuario')).toBeInTheDocument();
    expect(session.accessToken()).toBeNull();
  });

  it('enrolls 2FA with a QR code, then asks to sign in again', async () => {
    api({
      ...sinSesion,
      'POST /auth/login': sesion({ configurar2fa: true }),
      'POST /auth/2fa/setup': {
        status: 200,
        body: { secret: 'NDMV5FPNJMHXLJ6SKZJZ4XMPUJH2DC22', otpauthUri: 'otpauth://totp/RutaVital:mgarcia?secret=NDMV5FPNJMHXLJ6SKZJZ4XMPUJH2DC22&issuer=RutaVital' },
      },
      'POST /auth/2fa/confirm': { status: 204 },
    });
    render(<App />);
    const user = await iniciarSesion();

    expect(await screen.findByRole('img', { name: /código qr/i })).toBeInTheDocument();
    expect(screen.getByText('NDMV5FPNJMHXLJ6SKZJZ4XMPUJH2DC22')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Código de verificación'), '654321');
    await user.click(screen.getByRole('button', { name: /activar/i }));

    expect(await screen.findByText('Verificación en dos pasos activada. Ingrese de nuevo con su código.')).toBeInTheDocument();
  });

  it('lets the user choose among several sedes', async () => {
    api({
      ...sinSesion,
      'POST /auth/login': sesion(),
      'GET /auth/me': { status: 200, body: ME },
      'GET /auth/sedes': { status: 200, body: [SEDE_A, SEDE_B] },
    });
    render(<App />);
    const user = await iniciarSesion();

    await user.click(await screen.findByRole('button', { name: /Sede Norte/ }));
    await waitFor(() => expect(session.sede()).toBe('b'));
    expect((await screen.findAllByText('Sede Norte')).length).toBeGreaterThan(0);
  });

  it('explains when the user has no sede assigned', async () => {
    api({ ...sinSesion, 'POST /auth/login': sesion(), 'GET /auth/me': { status: 200, body: ME }, 'GET /auth/sedes': { status: 200, body: [] } });
    render(<App />);
    await iniciarSesion();
    expect(await screen.findByText('Su usuario no tiene sedes asignadas. Comuníquese con el administrador.')).toBeInTheDocument();
  });

  it('resumes an open session after a page reload (refresh cookie)', async () => {
    api({ 'POST /auth/refresh': sesion(), ...entrar });
    render(<App />);
    expect(await screen.findByText(/María García/)).toBeInTheDocument();
  });
});
