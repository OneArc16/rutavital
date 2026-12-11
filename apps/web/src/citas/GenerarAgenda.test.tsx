import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { session } from '../lib/api';
import { apiFalsa, type Ruta } from '../test/api-falsa';

const PERMISOS = ['agenda.configurar', 'admision.gestionar', 'cita.gestionar'];
const PR1 = '0193a1b2-0000-7000-8000-000000000001';
const PR2 = '0193a1b2-0000-7000-8000-000000000002';
const PROFESIONALES = [
  { id: PR1, profesion: 'medicina', especialidad: 'Medicina general', nombre: 'Juan Álvarez', registroRethus: 'R111' },
  { id: PR2, profesion: 'medicina', especialidad: 'Pediatría', nombre: 'Claudia Yejas', registroRethus: 'R222' },
];
/** Sede schedule: Monday and Friday mornings. */
const DE_SEDE = {
  id: 'h1',
  sedeId: 'a',
  profesionalId: null,
  profesional: null,
  nombre: 'Horario laboral de sede',
  activo: true,
  bloques: [
    { diaSemana: 1, horaInicio: '07:00', horaFin: '12:00' },
    { diaSemana: 5, horaInicio: '07:00', horaFin: '12:00' },
  ],
};
/** Claudia works Friday afternoons only. */
const PARTICULAR = {
  ...DE_SEDE,
  id: 'h2',
  profesionalId: PR2,
  profesional: { id: PR2, profesion: 'medicina', nombre: 'Claudia Yejas' },
  nombre: 'Tardes de Claudia',
  bloques: [{ diaSemana: 5, horaInicio: '14:00', horaFin: '18:00' }],
};

const RESULTADO = {
  id: null,
  simulada: true,
  modalidad: 'presencial',
  desde: '2027-01-08',
  hasta: '2027-01-11',
  duracionMinutos: 20,
  profesionales: 1,
  cupos: 15,
  detalle: [{ profesionalId: PR1, nombre: 'Juan Álvarez', horario: 'Horario laboral de sede', cupos: 15, sinHorario: false, porFecha: [{ fecha: '2027-01-08', cupos: 15 }] }],
};

function abrir(extra: Record<string, Ruta> = {}) {
  const calls = apiFalsa(PERMISOS, {
    'GET /profesionales': { status: 200, body: PROFESIONALES },
    'GET /horarios-laborales': { status: 200, body: [DE_SEDE, PARTICULAR] },
    'GET /agendas/generaciones': { status: 200, body: [] },
    ...extra,
  });
  window.history.pushState({}, '', '/agenda-medica/generar');
  render(<App />);
  return calls;
}

const cuerpo = (calls: ReturnType<typeof abrir>, key: string) => calls.filter((c) => c.key === key).at(-1)?.body as Record<string, unknown>;

/** Period Fri 8 – Mon 11 Jan 2027: Sat and Sun have no schedule, Mon 11 is "Reyes Magos". */
async function preparar(user: ReturnType<typeof userEvent.setup>, medicos = ['Juan']) {
  const form = await screen.findByRole('form', { name: 'Crear agenda' });
  await user.clear(within(form).getByLabelText('Desde'));
  await user.type(within(form).getByLabelText('Desde'), '2027-01-08');
  await user.clear(within(form).getByLabelText('Hasta'));
  await user.type(within(form).getByLabelText('Hasta'), '2027-01-11');
  for (const m of medicos) {
    await user.type(within(form).getByRole('combobox', { name: 'Agregar médicos' }), m);
    await user.click(within(await screen.findByRole('listbox', { name: 'Médicos de la sede' })).getByRole('option', { name: new RegExp(m) }));
  }
  return form;
}

describe('agenda builder (citas T12, S10-S12)', () => {
  beforeEach(() => session.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('marks holidays and days without schedule as dates without slots, and lets the user unmark them', async () => {
    const calls = abrir({ 'POST /agendas/calcular': { status: 200, body: RESULTADO } });
    const user = userEvent.setup();
    const form = await preparar(user);
    expect(within(form).getByText('4 días · del vie 8 ene al lun 11 ene')).toBeInTheDocument();

    await user.click(within(form).getByRole('button', { name: /Fechas sin cupos/ }));
    const dialogo = screen.getByRole('dialog', { name: 'Fechas sin cupos' });
    expect(within(dialogo).getByRole('checkbox', { name: /lun 11 ene.*Festivo: Reyes Magos/ })).toBeChecked();
    expect(within(dialogo).getByRole('checkbox', { name: /sáb 9 ene.*Sin horario/ })).toBeChecked();
    expect(within(dialogo).getByRole('checkbox', { name: /vie 8 ene/ })).not.toBeChecked();
    await user.click(within(dialogo).getByRole('checkbox', { name: /lun 11 ene/ }));
    await user.click(within(dialogo).getByRole('button', { name: 'Listo' }));

    await user.click(within(form).getByRole('button', { name: 'Calcular agenda' }));
    await vi.waitFor(() => expect(cuerpo(calls, 'POST /agendas/calcular')).toBeDefined());
    expect(cuerpo(calls, 'POST /agendas/calcular')).toEqual({
      modalidad: 'presencial',
      desde: '2027-01-08',
      hasta: '2027-01-11',
      duracionMinutos: 20,
      fechasExcluidas: ['2027-01-09', '2027-01-10'],
      medicos: [{ profesionalId: PR1, fechasExcluidas: [], dias: [] }],
    });
  });

  it("shows each doctor's dates from their schedule, and keeps per-doctor exclusions and minutes in the agenda", async () => {
    const calls = abrir({ 'POST /agendas/calcular': { status: 200, body: RESULTADO } });
    const user = userEvent.setup();
    const form = await preparar(user, ['Juan', 'Claudia']);

    const juan = within(form).getByRole('region', { name: 'Juan Álvarez' });
    expect(within(juan).getByText('Horario de sede')).toBeInTheDocument();
    expect(within(juan).getByText('07:00–12:00')).toBeInTheDocument();
    const claudia = within(form).getByRole('region', { name: 'Claudia Yejas' });
    expect(within(claudia).getByText('Horario particular: Tardes de Claudia')).toBeInTheDocument();
    expect(within(claudia).getByText('14:00–18:00')).toBeInTheDocument();

    await user.click(within(claudia).getByRole('button', { name: 'Excluir vie 8 ene' }));
    expect(within(claudia).getByRole('button', { name: 'Incluir vie 8 ene' })).toBeInTheDocument();
    await user.click(within(juan).getByRole('button', { name: /Minutos por consulta/ }));
    const dialogo = screen.getByRole('dialog', { name: 'Duración de cada consulta' });
    await user.click(within(dialogo).getByRole('button', { name: '30 min' }));
    await user.click(within(dialogo).getByRole('button', { name: 'Aplicar' }));
    expect(within(juan).getByRole('button', { name: /Minutos por consulta: 30 min/ })).toBeInTheDocument();

    await user.click(within(form).getByRole('button', { name: 'Quitar Claudia Yejas' }));
    await user.type(within(form).getByRole('combobox', { name: 'Agregar médicos' }), 'R222');
    await user.click(within(await screen.findByRole('listbox', { name: 'Médicos de la sede' })).getByRole('option', { name: /Claudia/ }));
    // Removing a doctor drops their adjustments; added again, they start clean.
    await user.click(within(claudiaDe(form)).getByRole('button', { name: 'Excluir vie 8 ene' }));

    await user.click(within(form).getByRole('button', { name: 'Calcular agenda' }));
    await vi.waitFor(() => expect(cuerpo(calls, 'POST /agendas/calcular')).toBeDefined());
    expect(cuerpo(calls, 'POST /agendas/calcular').medicos).toEqual([
      { profesionalId: PR1, duracionMinutos: 30, fechasExcluidas: [], dias: [] },
      { profesionalId: PR2, fechasExcluidas: ['2027-01-08'], dias: [] },
    ]);
  });

  it('customizes the blocks and minutes of a date for this agenda only', async () => {
    const calls = abrir({ 'POST /agendas/calcular': { status: 200, body: RESULTADO } });
    const user = userEvent.setup();
    const form = await preparar(user);
    const juan = within(form).getByRole('region', { name: 'Juan Álvarez' });

    await user.click(within(juan).getByRole('button', { name: 'Personalizar fechas y horas' }));
    const dialogo = screen.getByRole('dialog', { name: 'Personalizar fechas y horas' });
    await user.click(within(dialogo).getByRole('button', { name: 'vie 8 ene' }));
    const fin = within(dialogo).getByLabelText('Hasta (bloque 1)');
    await user.clear(fin);
    await user.type(fin, '10:00');
    await user.clear(within(dialogo).getByLabelText('Minutos por consulta'));
    await user.type(within(dialogo).getByLabelText('Minutos por consulta'), '22');
    await user.click(within(dialogo).getByRole('button', { name: 'Aplicar a esta agenda' }));
    expect(within(dialogo).getByText('Use múltiplos de 5, entre 5 y 240 minutos.')).toBeInTheDocument();
    await user.clear(within(dialogo).getByLabelText('Minutos por consulta'));
    await user.type(within(dialogo).getByLabelText('Minutos por consulta'), '15');
    await user.click(within(dialogo).getByRole('button', { name: 'Aplicar a esta agenda' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(within(juan).getByText('07:00–10:00')).toBeInTheDocument();
    expect(within(juan).getByText('Personalizado')).toBeInTheDocument();

    await user.click(within(form).getByRole('button', { name: 'Calcular agenda' }));
    await vi.waitFor(() => expect(cuerpo(calls, 'POST /agendas/calcular')).toBeDefined());
    expect(cuerpo(calls, 'POST /agendas/calcular').medicos).toEqual([
      { profesionalId: PR1, fechasExcluidas: [], dias: [{ fecha: '2027-01-08', bloques: [{ horaInicio: '07:00', horaFin: '10:00' }], duracionMinutos: 15 }] },
    ]);
  });

  it('changes the general length with quick or custom minutes (multiples of 5)', async () => {
    const calls = abrir({ 'POST /agendas/calcular': { status: 200, body: RESULTADO } });
    const user = userEvent.setup();
    const form = await preparar(user);
    await user.click(within(form).getByRole('button', { name: /Duración de cada consulta: 20 min/ }));
    const dialogo = screen.getByRole('dialog', { name: 'Duración de cada consulta' });
    await user.type(within(dialogo).getByLabelText('Minutos personalizados'), '243');
    await user.click(within(dialogo).getByRole('button', { name: 'Aplicar' }));
    expect(within(dialogo).getByText('Use múltiplos de 5, entre 5 y 240 minutos.')).toBeInTheDocument();
    await user.clear(within(dialogo).getByLabelText('Minutos personalizados'));
    await user.type(within(dialogo).getByLabelText('Minutos personalizados'), '25');
    await user.click(within(dialogo).getByRole('button', { name: 'Aplicar' }));
    await user.click(within(form).getByRole('button', { name: 'Teleconsulta' }));
    await user.click(within(form).getByRole('button', { name: 'Calcular agenda' }));
    await vi.waitFor(() => expect(cuerpo(calls, 'POST /agendas/calcular')).toBeDefined());
    expect(cuerpo(calls, 'POST /agendas/calcular')).toMatchObject({ duracionMinutos: 25, modalidad: 'teleconsulta' });
  });

  it('asks for a doctor before calculating', async () => {
    const calls = abrir();
    const user = userEvent.setup();
    const form = await preparar(user, []);
    await user.click(within(form).getByRole('button', { name: 'Calcular agenda' }));
    expect(within(form).getByText('Agregue al menos un médico.')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /agendas/calcular')).toBe(false);
  });

  it('calculates first, then creates the same agenda; a change discards the calculation', async () => {
    const calls = abrir({
      'POST /agendas/calcular': { status: 200, body: RESULTADO },
      'POST /agendas/generar': { status: 201, body: { ...RESULTADO, id: 'g1', simulada: undefined } },
    });
    const user = userEvent.setup();
    const form = await preparar(user);
    expect(within(form).queryByRole('button', { name: 'Crear agenda' })).not.toBeInTheDocument();
    await user.click(within(form).getByRole('button', { name: 'Calcular agenda' }));

    const resultado = await screen.findByRole('region', { name: 'Resultado del cálculo' });
    expect(within(resultado).getByText('15 cupos')).toBeInTheDocument();
    expect(within(resultado).getByText(/vie 8 ene: 15/)).toBeInTheDocument();
    await user.click(within(resultado).getByRole('button', { name: 'Crear agenda' }));
    expect(await screen.findByText(/Se crearon 15 cupos/)).toBeInTheDocument();
    expect(cuerpo(calls, 'POST /agendas/generar')).toEqual(cuerpo(calls, 'POST /agendas/calcular'));

    await user.click(within(form).getByRole('button', { name: 'Teleconsulta' }));
    expect(screen.queryByRole('region', { name: 'Resultado del cálculo' })).not.toBeInTheDocument();
  });
});

function claudiaDe(form: HTMLElement) {
  return within(form).getByRole('region', { name: 'Claudia Yejas' });
}
