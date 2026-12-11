import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { session } from '../lib/api';
import { apiFalsa, type Ruta } from '../test/api-falsa';

const PERMISOS = ['agenda.configurar', 'admision.gestionar', 'cita.gestionar'];
/** The API uses UUIDs; the shared rules check them. */
const PR1 = '0193a1b2-0000-7000-8000-000000000001';
const PR2 = '0193a1b2-0000-7000-8000-000000000002';
const PROFESIONALES = [
  { id: PR1, profesion: 'medicina', especialidad: null, nombre: 'Juan Álvarez' },
  { id: PR2, profesion: 'medicina', especialidad: null, nombre: 'Claudia Yejas' },
];
const DE_SEDE = {
  id: 'h1',
  sedeId: 'a',
  profesionalId: null,
  profesional: null,
  nombre: 'Horario laboral de sede',
  activo: true,
  bloques: [
    { diaSemana: 1, horaInicio: '07:00', horaFin: '12:00' },
    { diaSemana: 1, horaInicio: '13:00', horaFin: '16:30' },
    { diaSemana: 5, horaInicio: '07:00', horaFin: '12:00' },
  ],
};
const PARTICULAR = { ...DE_SEDE, id: 'h2', profesionalId: PR2, profesional: { id: PR2, profesion: 'medicina', nombre: 'Claudia Yejas' }, nombre: 'Horario de Claudia' };

function abrir(ruta: string, extra: Record<string, Ruta> = {}) {
  const calls = apiFalsa(PERMISOS, {
    'GET /profesionales': { status: 200, body: PROFESIONALES },
    'GET /horarios-laborales': { status: 200, body: [DE_SEDE, PARTICULAR] },
    'GET /agendas/generaciones': { status: 200, body: [] },
    ...extra,
  });
  window.history.pushState({}, '', ruta);
  render(<App />);
  return calls;
}

describe('"Agenda médica" module (citas T10)', () => {
  beforeEach(() => session.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('groups "Horario laboral" and "Generar agenda" under "Agenda médica" in the menu', async () => {
    abrir('/agenda-medica/horario-laboral');
    const nav = await screen.findByRole('navigation', { name: 'Módulos' });
    expect(within(nav).getByRole('link', { name: 'Agenda médica' })).toBeInTheDocument();
    const sub = within(nav).getByRole('list', { name: 'Agenda médica' });
    expect(within(sub).getByRole('link', { name: 'Horario laboral' })).toHaveAttribute('aria-current', 'page');
    expect(within(sub).getByRole('link', { name: 'Generar agenda' })).toBeInTheDocument();
  });

  it('lists the configured schedules: sede-wide and particular, with their blocks by day', async () => {
    abrir('/agenda-medica/horario-laboral');
    const lista = await screen.findByRole('region', { name: 'Horarios configurados' });
    const sede = (await within(lista).findByText('Todos los médicos sin horario particular')).closest('article')!;
    expect(within(sede).getByText('Sede')).toBeInTheDocument();
    expect(within(sede).getByText('07:00–12:00 · 13:00–16:30')).toBeInTheDocument();
    const particular = within(lista).getByText('Claudia Yejas').closest('article')!;
    expect(within(particular).getByText('Particular')).toBeInTheDocument();
  });

  it('creates a schedule for one doctor with blocks per day', async () => {
    const calls = abrir('/agenda-medica/horario-laboral', { 'POST /horarios-laborales': { status: 201, body: { ...PARTICULAR, id: 'h3' } } });
    const user = userEvent.setup();
    const form = await screen.findByRole('form', { name: 'Nuevo horario laboral' });
    await user.click(within(form).getByRole('button', { name: 'Un médico' }));
    await within(form).findByRole('option', { name: /Juan Álvarez/ });
    await user.selectOptions(within(form).getByLabelText('Médico'), PR1);
    await user.clear(within(form).getByLabelText('Nombre'));
    await user.type(within(form).getByLabelText('Nombre'), 'Horario de Juan');
    const sabado = within(form).getByRole('group', { name: 'Sábado' });
    await user.click(within(sabado).getByRole('button', { name: 'Agregar bloque el sábado' }));
    await user.click(within(form).getByRole('button', { name: 'Guardar horario' }));

    await vi.waitFor(() => expect(calls.some((c) => c.key === 'POST /horarios-laborales')).toBe(true));
    const body = calls.find((c) => c.key === 'POST /horarios-laborales')!.body as { profesionalId: string; nombre: string; bloques: { diaSemana: number }[] };
    expect(body).toMatchObject({ profesionalId: PR1, nombre: 'Horario de Juan' });
    expect(body.bloques).toContainEqual({ diaSemana: 1, horaInicio: '07:00', horaFin: '12:00' });
    expect(body.bloques).toContainEqual({ diaSemana: 6, horaInicio: '07:00', horaFin: '12:00' });
  });

  it('shows the API refusal as an error notification, not inside the form', async () => {
    abrir('/agenda-medica/horario-laboral', { 'POST /horarios-laborales': { status: 409, body: { message: 'La sede ya tiene un horario laboral activo.' } } });
    const user = userEvent.setup();
    const form = await screen.findByRole('form', { name: 'Nuevo horario laboral' });
    await user.click(within(form).getByRole('button', { name: 'Guardar horario' }));
    const aviso = await screen.findByText('La sede ya tiene un horario laboral activo.');
    expect(aviso.closest('[data-sonner-toast]')).toHaveAttribute('data-type', 'error');
    expect(within(form).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('flags blocks of the same day that overlap', async () => {
    const calls = abrir('/agenda-medica/horario-laboral');
    const user = userEvent.setup();
    const form = await screen.findByRole('form', { name: 'Nuevo horario laboral' });
    const lunes = within(form).getByRole('group', { name: 'Lunes' });
    await user.click(within(lunes).getByRole('button', { name: 'Agregar bloque el lunes' }));
    await user.click(within(form).getByRole('button', { name: 'Guardar horario' }));
    expect(within(lunes).getAllByText('Los bloques del mismo día no pueden cruzarse.').length).toBeGreaterThan(0);
    expect(calls.some((c) => c.key === 'POST /horarios-laborales')).toBe(false);
  });

  it('edits a configured schedule and deactivates another after confirming', async () => {
    const calls = abrir('/agenda-medica/horario-laboral', {
      'PUT /horarios-laborales/h1': { status: 200, body: DE_SEDE },
      'PATCH /horarios-laborales/h2/desactivar': { status: 200, body: { ...PARTICULAR, activo: false } },
    });
    const user = userEvent.setup();
    const lista = await screen.findByRole('region', { name: 'Horarios configurados' });
    await user.click(await within(lista).findByRole('button', { name: 'Editar Horario laboral de sede' }));
    const form = screen.getByRole('form', { name: 'Editar horario laboral' });
    expect(within(form).getByLabelText('Nombre')).toHaveValue('Horario laboral de sede');
    await user.click(within(form).getByRole('button', { name: 'Guardar cambios' }));
    await vi.waitFor(() => expect(calls.some((c) => c.key === 'PUT /horarios-laborales/h1')).toBe(true));
    expect(calls.find((c) => c.key === 'PUT /horarios-laborales/h1')?.body).toEqual({ nombre: 'Horario laboral de sede', bloques: DE_SEDE.bloques });

    await user.click(within(lista).getByRole('button', { name: 'Desactivar Horario de Claudia' }));
    await user.click(within(lista).getByRole('button', { name: 'Confirmar' }));
    await vi.waitFor(() => expect(calls.some((c) => c.key === 'PATCH /horarios-laborales/h2/desactivar')).toBe(true));
  });

  it('generates an agenda for the chosen dates and doctors and shows the result per doctor', async () => {
    const calls = abrir('/agenda-medica/generar', {
      'POST /agendas/generar': {
        status: 201,
        body: {
          id: 'g1',
          desde: '2027-03-01',
          hasta: '2027-03-05',
          duracionMinutos: 20,
          profesionales: 2,
          cupos: 120,
          detalle: [
            { profesionalId: PR1, nombre: 'Juan Álvarez', horario: 'Horario laboral de sede', cupos: 120, sinHorario: false },
            { profesionalId: PR2, nombre: 'Claudia Yejas', horario: null, cupos: 0, sinHorario: true },
          ],
        },
      },
    });
    const user = userEvent.setup();
    const form = await screen.findByRole('form', { name: 'Generar agenda' });
    await user.clear(within(form).getByLabelText('Desde'));
    await user.type(within(form).getByLabelText('Desde'), '2027-03-01');
    await user.clear(within(form).getByLabelText('Hasta'));
    await user.type(within(form).getByLabelText('Hasta'), '2027-03-05');
    await user.selectOptions(within(form).getByLabelText('Duración del cupo'), '20');
    await within(form).findByLabelText('Juan Álvarez');
    await user.click(within(form).getByRole('button', { name: 'Generar agenda' }));

    expect(await screen.findByText(/Se crearon 120 cupos/)).toBeInTheDocument();
    expect(screen.getByText('Sin horario laboral')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /agendas/generar')?.body).toEqual({
      desde: '2027-03-01',
      hasta: '2027-03-05',
      duracionMinutos: 20,
      profesionalIds: [PR1, PR2],
    });
  });
});
