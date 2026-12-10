import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { session } from '../lib/api';
import { apiFalsa, type Ruta } from '../test/api-falsa';

const PERMISOS = ['agenda.configurar', 'admision.gestionar'];
const PROFESIONALES = [{ id: 'pr1', profesion: 'medicina', especialidad: null, nombre: 'Juan Álvarez' }];
const LUNES = {
  id: 'h1',
  profesionalId: 'pr1',
  sedeId: 'a',
  diaSemana: 1,
  horaInicio: '08:00',
  horaFin: '12:00',
  duracionMinutos: 20,
  vigenteDesde: '2027-01-01',
  vigenteHasta: null,
  activo: true,
};

function abrir(extra: Record<string, Ruta> = {}) {
  const calls = apiFalsa(PERMISOS, {
    'GET /profesionales': { status: 200, body: PROFESIONALES },
    'GET /profesionales/pr1/horarios': { status: 200, body: [LUNES] },
    'GET /profesionales/pr1/bloqueos': { status: 200, body: [] },
    ...extra,
  });
  window.history.pushState({}, '', '/horarios');
  render(<App />);
  return calls;
}

async function elegirProfesional() {
  const user = userEvent.setup();
  await screen.findByRole('option', { name: /Juan Álvarez/ });
  await user.selectOptions(screen.getByLabelText('Profesional'), 'pr1');
  return user;
}

describe('professional schedules screen (citas T5)', () => {
  beforeEach(() => session.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('shows the module only with agenda.configurar and lists the weekly schedule of the chosen professional', async () => {
    abrir();
    const nav = await screen.findByRole('navigation', { name: 'Módulos' });
    expect(within(nav).getByRole('link', { name: 'Horarios' })).toBeInTheDocument();
    await elegirProfesional();
    const semana = await screen.findByRole('region', { name: 'Horario semanal' });
    expect(await within(semana).findByText('Lunes', { selector: 'span' })).toBeInTheDocument();
    expect(within(semana).getByText('08:00 – 12:00 · cupos de 20 min')).toBeInTheDocument();
  });

  it('adds a schedule validated with the shared rules', async () => {
    const calls = abrir({ 'POST /profesionales/pr1/horarios': { status: 201, body: { ...LUNES, id: 'h2', diaSemana: 3 } } });
    const user = await elegirProfesional();
    const semana = await screen.findByRole('region', { name: 'Horario semanal' });
    await user.selectOptions(within(semana).getByLabelText('Día'), '3');
    await user.clear(within(semana).getByLabelText('Desde'));
    await user.type(within(semana).getByLabelText('Desde'), '14:00');
    await user.clear(within(semana).getByLabelText('Hasta'));
    await user.type(within(semana).getByLabelText('Hasta'), '13:00');
    await user.click(within(semana).getByRole('button', { name: 'Agregar horario' }));
    expect(within(semana).getByText('La hora final debe ser posterior a la inicial.')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /profesionales/pr1/horarios')).toBe(false);

    await user.clear(within(semana).getByLabelText('Hasta'));
    await user.type(within(semana).getByLabelText('Hasta'), '18:00');
    await user.click(within(semana).getByRole('button', { name: 'Agregar horario' }));
    await vi.waitFor(() => expect(calls.some((c) => c.key === 'POST /profesionales/pr1/horarios')).toBe(true));
    expect(calls.find((c) => c.key === 'POST /profesionales/pr1/horarios')?.body).toMatchObject({
      diaSemana: 3,
      horaInicio: '14:00',
      horaFin: '18:00',
      duracionMinutos: 20,
    });
  });

  it('shows the API message when the schedule overlaps', async () => {
    abrir({ 'POST /profesionales/pr1/horarios': { status: 409, body: { message: 'El horario se cruza con otro horario del profesional.' } } });
    const user = await elegirProfesional();
    const semana = await screen.findByRole('region', { name: 'Horario semanal' });
    await user.click(within(semana).getByRole('button', { name: 'Agregar horario' }));
    expect(await within(semana).findByRole('alert')).toHaveTextContent('El horario se cruza con otro horario del profesional.');
  });

  it('deactivates a schedule after confirming', async () => {
    const calls = abrir({ 'PATCH /horarios/h1/desactivar': { status: 200, body: { ...LUNES, activo: false } } });
    const user = await elegirProfesional();
    await user.click(await screen.findByRole('button', { name: 'Quitar horario del lunes 08:00 – 12:00' }));
    await user.click(screen.getByRole('button', { name: 'Confirmar' }));
    await vi.waitFor(() => expect(calls.some((c) => c.key === 'PATCH /horarios/h1/desactivar')).toBe(true));
  });

  it('blocks a period with a reason, sent in Bogotá time', async () => {
    const calls = abrir({ 'POST /profesionales/pr1/bloqueos': { status: 201, body: { id: 'b1' } } });
    const user = await elegirProfesional();
    const bloqueos = await screen.findByRole('region', { name: 'Bloqueos' });
    await user.type(within(bloqueos).getByLabelText('Desde'), '2027-02-01T08:00');
    await user.type(within(bloqueos).getByLabelText('Hasta'), '2027-02-05T18:00');
    await user.type(within(bloqueos).getByLabelText('Motivo'), 'Vacaciones');
    await user.click(within(bloqueos).getByRole('button', { name: 'Bloquear' }));
    await vi.waitFor(() => expect(calls.some((c) => c.key === 'POST /profesionales/pr1/bloqueos')).toBe(true));
    expect(calls.find((c) => c.key === 'POST /profesionales/pr1/bloqueos')?.body).toEqual({
      desde: '2027-02-01T08:00:00-05:00',
      hasta: '2027-02-05T18:00:00-05:00',
      motivo: 'Vacaciones',
    });
  });
});
