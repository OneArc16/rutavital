import { hoyEnBogota } from '@rutavital/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { session } from '../lib/api';
import { apiFalsa, type Ruta } from '../test/api-falsa';

const hoy = hoyEnBogota();
const PERMISOS = ['paciente.leer', 'admision.gestionar', 'cita.gestionar'];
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
  eps: { codigo: 'EPS001', nombre: 'EPS Demo' },
  municipio: { codigo: '05001', nombre: 'Medellín', departamentoNombre: 'Antioquia' },
  acompanantes: [],
};
const PROFESIONALES = [{ id: 'pr1', profesion: 'medicina', especialidad: null, nombre: 'Juan Álvarez' }];
/** 08:00 and 08:20 in Bogotá (UTC−5) today. */
const CUPOS = [
  { id: 'cu1', inicio: `${hoy}T13:00:00.000Z`, fin: `${hoy}T13:20:00.000Z`, libre: true },
  { id: 'cu2', inicio: `${hoy}T13:20:00.000Z`, fin: `${hoy}T13:40:00.000Z`, libre: false },
];
const CITA = {
  id: 'c1',
  estado: 'asignada',
  inicio: `${hoy}T13:00:00.000Z`,
  fin: `${hoy}T13:20:00.000Z`,
  tipoAtencion: 'ruta_pym',
  nota: null,
  motivoCancelacion: null,
  admisionId: null,
  pacienteId: 'p1',
  profesionalId: 'pr1',
  paciente: { id: 'p1', tipoDoc: 'CC', numDoc: '1020304050', primerApellido: 'Gómez', primerNombre: 'Laura' },
  profesional: { id: 'pr1', profesion: 'medicina', nombre: 'Juan Álvarez' },
};

function base(extra: Record<string, Ruta> = {}) {
  return apiFalsa(PERMISOS, {
    'GET /pacientes': { status: 200, body: PACIENTE },
    'GET /profesionales': { status: 200, body: PROFESIONALES },
    'GET /profesionales/pr1/cupos': { status: 200, body: CUPOS },
    'GET /citas': { status: 200, body: [CITA] },
    ...extra,
  });
}

function abrir(ruta: string) {
  window.history.pushState({}, '', ruta);
  render(<App />);
}

describe('appointments screen (citas T6)', () => {
  beforeEach(() => session.clear());
  afterEach(() => vi.unstubAllGlobals());

  it("assigns a free slot to the patient, showing taken slots as unavailable", async () => {
    const calls = base({ 'POST /citas': { status: 201, body: CITA } });
    abrir('/citas?tipoDoc=CC&numDoc=1020304050');
    const user = userEvent.setup();
    const asignar = await screen.findByRole('region', { name: 'Asignar cita' });
    expect(await within(asignar).findByText('Laura Gómez')).toBeInTheDocument();
    await within(asignar).findByRole('option', { name: /Juan Álvarez/ });
    await user.selectOptions(within(asignar).getByLabelText('Profesional'), 'pr1');

    const ocho = await within(asignar).findByRole('button', { name: '08:00' });
    expect(within(asignar).getByRole('button', { name: '08:20 ocupado' })).toBeDisabled();
    await user.click(ocho);
    expect(ocho).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(asignar).getByRole('button', { name: 'Asignar cita' }));

    // The confirmation is a success notification (Sonner), not an inline message.
    const aviso = await screen.findByText('Cita asignada');
    expect(aviso.closest('[data-sonner-toast]')).toHaveAttribute('data-type', 'success');
    expect(screen.getByText(/Laura Gómez · .* con Juan Álvarez/)).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /citas')?.body).toEqual({ pacienteId: 'p1', cupoId: 'cu1' });
  });

  it('asks for a slot before assigning', async () => {
    const calls = base();
    abrir('/citas?tipoDoc=CC&numDoc=1020304050');
    const user = userEvent.setup();
    const asignar = await screen.findByRole('region', { name: 'Asignar cita' });
    await within(asignar).findByText('Laura Gómez');
    await within(asignar).findByRole('option', { name: /Juan Álvarez/ });
    await user.selectOptions(within(asignar).getByLabelText('Profesional'), 'pr1');
    await within(asignar).findByRole('button', { name: '08:00' });
    await user.click(within(asignar).getByRole('button', { name: 'Asignar cita' }));
    expect(within(asignar).getByText('Elija un cupo libre.')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /citas')).toBe(false);
  });

  it("registers today's arrival and opens the admission", async () => {
    const calls = base({
      'POST /citas/c1/llegada': { status: 201, body: { ...CITA, estado: 'cumplida', admisionId: 'ad1' } },
      'GET /admisiones/ad1': {
        status: 200,
        body: {
          id: 'ad1',
          estado: 'registrada',
          pacienteId: 'p1',
          tipoAtencion: null,
          cursoVida: null,
          fechaAtencion: null,
          profesional: null,
          cobroExonerado: false,
          cobroPendiente: false,
          cita: { id: 'c1', profesionalId: 'pr1', fecha: hoy, tipoAtencion: 'ruta_pym' },
          paciente: { id: 'p1', tipoDoc: 'CC', numDoc: '1020304050', primerApellido: 'Gómez', primerNombre: 'Laura', fechaNacimiento: '1990-03-15' },
        },
      },
      'GET /admisiones/ad1/contratos': { status: 200, body: [] },
      'GET /admisiones/ad1/soportes': { status: 200, body: [] },
      'GET /pacientes/p1/capita': { status: 200, body: { enCapita: false, motivo: 'Sin contrato de cápita.' } },
    });
    abrir('/citas');
    const user = userEvent.setup();
    const dia = await screen.findByRole('region', { name: 'Citas del día' });
    const fila = (await within(dia).findByText('Laura Gómez')).closest('li')!;
    expect(within(fila).getByText('08:00')).toBeInTheDocument();
    await user.click(within(fila).getByRole('button', { name: 'Registrar llegada' }));

    expect(await screen.findByRole('heading', { name: 'Admisión de Laura Gómez' })).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /citas/c1/llegada')).toBe(true);
    // The activation starts with the appointment's professional and attention type (S5).
    const activar = await screen.findByRole('form', { name: 'Activar admisión' });
    expect(within(activar).getByLabelText('Tipo de atención')).toHaveValue('ruta_pym');
    await vi.waitFor(() => expect(within(activar).getByLabelText('Profesional')).toHaveValue('pr1'));
  });

  it('cancels an appointment with a reason', async () => {
    const calls = base({ 'POST /citas/c1/cancelar': { status: 200, body: { ...CITA, estado: 'cancelada', motivoCancelacion: 'El paciente llamó' } } });
    abrir('/citas');
    const user = userEvent.setup();
    const dia = await screen.findByRole('region', { name: 'Citas del día' });
    const fila = (await within(dia).findByText('Laura Gómez')).closest('li')!;
    await user.click(within(fila).getByRole('button', { name: 'Cancelar cita' }));
    await user.type(within(fila).getByLabelText('Motivo de cancelación'), 'El paciente llamó');
    await user.click(within(fila).getByRole('button', { name: 'Confirmar cancelación' }));
    await vi.waitFor(() => expect(calls.some((c) => c.key === 'POST /citas/c1/cancelar')).toBe(true));
    expect(calls.find((c) => c.key === 'POST /citas/c1/cancelar')?.body).toEqual({ motivo: 'El paciente llamó' });
  });

  it("shows the patient's upcoming appointments on the patient card, with a shortcut to assign", async () => {
    base({ 'GET /pacientes/p1/citas': { status: 200, body: [CITA] } });
    abrir('/pacientes?tipoDoc=CC&numDoc=1020304050');
    const proximas = await screen.findByRole('region', { name: 'Próximas citas' });
    expect(await within(proximas).findByText(/Juan Álvarez/)).toBeInTheDocument();
    expect(within(proximas).getByRole('link', { name: 'Asignar cita' })).toHaveAttribute('href', '/citas?tipoDoc=CC&numDoc=1020304050');
  });
});
