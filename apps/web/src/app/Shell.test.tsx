import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { session } from '../lib/api';

const ME = { id: 'u1', usuario: 'mgarcia', nombres: 'María', apellidos: 'García', email: 'm@ips.co' };
const RECEPCION = {
  sedeId: 'a',
  nombre: 'Sede Centro',
  roles: ['admisionista'],
  permisos: ['agenda.leer', 'paciente.leer', 'paciente.crear', 'admision.gestionar', 'caja.recaudar'],
};
const CONSULTORIO = { sedeId: 'b', nombre: 'Sede Norte', roles: ['auditor_medico'], permisos: ['hc.leer'] };

const AGENDA = {
  fecha: '2026-12-08',
  profesionales: [
    {
      profesional: { id: 'p1', nombre: 'Juan Álvarez', profesion: 'medicina' },
      admisiones: [
        {
          id: 'a1',
          estado: 'activada',
          tipoAtencion: 'ruta_pym',
          cursoVida: 'primera_infancia',
          paciente: { id: 'x1', tipoDoc: 'RC', numDoc: '1111', primerApellido: 'Pérez' , primerNombre: 'Sofía'},
        },
        {
          id: 'a2',
          estado: 'anulada',
          tipoAtencion: 'consulta_externa',
          cursoVida: 'adultez',
          paciente: { id: 'x2', tipoDoc: 'CC', numDoc: '2222', primerApellido: 'Ruiz' , primerNombre: 'Pedro'},
        },
      ],
    },
  ],
};

function api(sedes: unknown[], extra: Record<string, unknown> = {}) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input).replace(/^\/api/, '');
      const key = `${init.method ?? 'GET'} ${url.split('?')[0]}`;
      calls.push(`${init.method ?? 'GET'} ${url}`);
      const routes: Record<string, unknown> = {
        'POST /auth/refresh': { accessToken: 'tok', expiresIn: 900, debeCambiarContrasena: false, configurar2fa: false },
        'GET /auth/me': ME,
        'GET /auth/sedes': sedes,
        'GET /agenda': AGENDA,
        ...extra,
      };
      if (!(key in routes)) throw new Error(`Unexpected request: ${key}`);
      return new Response(JSON.stringify(routes[key]), { status: 200 });
    }),
  );
  return calls;
}

describe('application shell (T9)', () => {
  beforeEach(() => {
    session.clear();
    window.history.pushState({}, '', '/');
  });
  afterEach(() => vi.unstubAllGlobals());

  it('shows only the modules the user may use in the active sede', async () => {
    api([RECEPCION]);
    render(<App />);
    const nav = await screen.findByRole('navigation', { name: 'Módulos' });
    expect(within(nav).getByRole('link', { name: /agenda/i })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: /pacientes/i })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: /caja/i })).toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: /mi bandeja/i })).not.toBeInTheDocument();
  });

  it('uses theme-aware contrast colors in the dashboard hero', async () => {
    api([RECEPCION]);
    render(<App />);

    const heading = await screen.findByRole('heading', { name: 'Hola, María' });
    const hero = heading.closest('div.rv-appear')! as HTMLElement;
    expect(hero).toHaveClass('text-primario-contraste');
    expect(within(hero).getByText(/\d{4}/).parentElement as HTMLElement).toHaveClass('text-primario-contraste');
    expect(within(hero).getByText(/Su jornada de atención/)).toHaveClass('text-primario-contraste');
    expect(within(hero).getByText('Sede Centro').parentElement as HTMLElement).toHaveClass('text-primario-contraste');
    expect(within(hero).getByRole('link', { name: /Ir a la agenda/ })).toHaveClass('bg-primario-tenue', 'text-primario');
  });

  it('switches the active sede and recomputes the menu', async () => {
    api([RECEPCION, CONSULTORIO]);
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Sede Centro/ }));
    const nav = await screen.findByRole('navigation', { name: 'Módulos' });
    expect(within(nav).getByRole('link', { name: /agenda/i })).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Sede activa'), 'b');
    expect(session.sede()).toBe('b');
    expect(within(nav).queryByRole('link', { name: /agenda/i })).not.toBeInTheDocument();
  });

  it('shows the daily agenda grouped by professional, with life-course chips and states', async () => {
    const calls = api([RECEPCION]);
    render(<App />);
    const user = userEvent.setup();
    const nav = await screen.findByRole('navigation', { name: 'Módulos' });
    await user.click(within(nav).getByRole('link', { name: /agenda/i }));

    expect(await screen.findByRole('heading', { name: 'Juan Álvarez' })).toBeInTheDocument();
    expect(screen.getByText('2 atenciones')).toBeInTheDocument();
    expect(screen.getByText('Sofía Pérez')).toBeInTheDocument();
    expect(screen.getByText('Primera infancia')).toBeInTheDocument();
    expect(screen.getByText('Anulada')).toBeInTheDocument();
    expect(calls.some((c) => c.startsWith('GET /agenda?fecha='))).toBe(true);
  });

  it('keeps the sidebar as icons until hovered, and can pin it open', async () => {
    localStorage.removeItem('rv.menu.fijado');
    api([RECEPCION]);
    render(<App />);
    const user = userEvent.setup();
    const menu = await screen.findByRole('complementary', { name: 'Menú principal' });
    const nav = within(menu).getByRole('navigation', { name: 'Módulos' });
    expect(within(nav).getByRole('link', { name: 'Agenda' })).toBeInTheDocument();
    expect(menu).toHaveAttribute('data-abierto', 'false');

    await user.hover(menu);
    await vi.waitFor(() => expect(menu).toHaveAttribute('data-abierto', 'true'));
    await user.unhover(menu);
    await vi.waitFor(() => expect(menu).toHaveAttribute('data-abierto', 'false'));

    await user.click(within(menu).getByRole('button', { name: 'Fijar menú abierto' }));
    await user.unhover(menu);
    expect(menu).toHaveAttribute('data-abierto', 'true');
    expect(within(menu).getByRole('button', { name: 'Soltar menú' })).toBeInTheDocument();
  });

  it('closes again after clicking a module and moving the cursor away', async () => {
    localStorage.removeItem('rv.menu.fijado');
    api([RECEPCION]);
    render(<App />);
    const user = userEvent.setup();
    const menu = await screen.findByRole('complementary', { name: 'Menú principal' });
    await user.hover(menu);
    await vi.waitFor(() => expect(menu).toHaveAttribute('data-abierto', 'true'));
    await user.click(within(menu).getByRole('link', { name: 'Agenda' }));
    await user.unhover(menu);
    expect(menu).toHaveAttribute('data-abierto', 'false');
  });

  it('keeps sede, user and sign-out in the sidebar, with no top bar', async () => {
    api([RECEPCION, CONSULTORIO]);
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Sede Centro/ }));
    const menu = await screen.findByRole('complementary', { name: 'Menú principal' });
    expect(within(menu).getByLabelText('Sede activa')).toHaveValue('a');
    expect(within(menu).getByText('María García')).toBeInTheDocument();
    expect(within(menu).getByRole('button', { name: 'Salir' })).toBeInTheDocument();
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
  });

  it('opens the sidebar while the keyboard moves through it', async () => {
    localStorage.removeItem('rv.menu.fijado');
    api([RECEPCION]);
    render(<App />);
    const user = userEvent.setup();
    const menu = await screen.findByRole('complementary', { name: 'Menú principal' });
    await user.tab();
    expect(menu.contains(document.activeElement)).toBe(true);
    expect(menu).toHaveAttribute('data-abierto', 'true');
  });
});
