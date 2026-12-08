import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { api, session } from '../lib/api';

const MIN = 60_000;
const ME = { id: 'u1', usuario: 'mgarcia', nombres: 'María', apellidos: 'García', email: 'm@ips.co' };
const SEDE = { sedeId: 'a', nombre: 'Sede Centro', roles: ['admisionista'], permisos: [] };

function api_(calls: string[]) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const key = `${init.method ?? 'GET'} ${String(input).replace(/^\/api/, '')}`;
      calls.push(key);
      const routes: Record<string, [number, unknown]> = {
        'POST /auth/refresh': [200, { accessToken: 'tok', expiresIn: 900, debeCambiarContrasena: false, configurar2fa: false }],
        'GET /auth/me': [200, ME],
        'GET /auth/sedes': [200, [SEDE]],
        'POST /auth/logout': [204, undefined],
        'GET /pacientes': [200, {}],
      };
      const [status, body] = routes[key] ?? [404, { message: 'no' }];
      return new Response(body === undefined ? null : JSON.stringify(body), { status });
    }),
  );
}

async function abrirSesion(calls: string[]) {
  api_(calls);
  render(<App />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(screen.getByText(/María García/)).toBeInTheDocument();
}

const avanzar = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

/** Fake timers: clicks use fireEvent (sync); userEvent's internal waits hang under fake timers. */
describe('inactivity (S4: 60 minutes, warning at 55)', () => {
  beforeEach(() => {
    session.clear();
    vi.useFakeTimers({ shouldAdvanceTime: false });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('warns at 55 minutes with a countdown', async () => {
    await abrirSesion([]);
    await avanzar(54 * MIN);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

    await avanzar(1 * MIN);
    const aviso = screen.getByRole('alertdialog');
    expect(aviso).toHaveTextContent('05:00');
    expect(screen.getByRole('button', { name: 'Seguir conectado' })).toHaveFocus();

    await avanzar(61_000);
    expect(aviso).toHaveTextContent('03:59');
  });

  it('"Seguir conectado" renews the session on the server and hides the warning', async () => {
    const calls: string[] = [];
    await abrirSesion(calls);
    await avanzar(56 * MIN);

    const antes = calls.filter((c) => c === 'GET /auth/me').length;
    fireEvent.click(screen.getByRole('button', { name: 'Seguir conectado' }));
    await avanzar(0);

    expect(calls.filter((c) => c === 'GET /auth/me').length).toBe(antes + 1);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await avanzar(10 * MIN);
    expect(screen.getByText(/María García/)).toBeInTheDocument();
  });

  it('closes the session at 60 minutes', async () => {
    const calls: string[] = [];
    await abrirSesion(calls);
    await avanzar(60 * MIN);

    expect(screen.getByText('Su sesión se cerró por inactividad. Ingrese de nuevo.')).toBeInTheDocument();
    expect(screen.getByLabelText('Usuario')).toBeInTheDocument();
    expect(calls).toContain('POST /auth/logout');
    expect(session.accessToken()).toBeNull();
  });

  it('any successful authenticated request restarts the clock', async () => {
    await abrirSesion([]);
    await avanzar(50 * MIN);
    await act(async () => {
      await api.get('/pacientes');
    });
    await avanzar(50 * MIN);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('signs out on request', async () => {
    const calls: string[] = [];
    await abrirSesion(calls);

    fireEvent.click(screen.getByRole('button', { name: /salir/i }));
    await avanzar(0);

    expect(calls).toContain('POST /auth/logout');
    expect(screen.getByText('Sesión cerrada.')).toBeInTheDocument();
  });
});
