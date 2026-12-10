import { hoyEnBogota } from '@rutavital/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { session } from '../lib/api';
import { apiFalsa, type Ruta } from '../test/api-falsa';

const PERMISOS = ['paciente.leer', 'admision.gestionar'];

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
  acompanantes: [],
};

const REGISTRADA = {
  id: 'ad1',
  estado: 'registrada',
  pacienteId: 'p1',
  tipoAtencion: null,
  cursoVida: null,
  fechaAtencion: null,
  profesional: null,
  contratoId: null,
  cucon: null,
  modalidadContrato: null,
  numeroAutorizacion: null,
  cobroConcepto: null,
  cobroValor: null,
  cobroExonerado: false,
  cobroPendiente: false,
  cobroMotivo: null,
  motivoAnulacion: null,
  paciente: { id: 'p1', tipoDoc: 'CC', numDoc: '1020304050', primerApellido: 'Gómez', primerNombre: 'Laura', fechaNacimiento: '1990-03-15' },
};

const ACTIVADA = {
  ...REGISTRADA,
  estado: 'activada',
  tipoAtencion: 'consulta_externa',
  cursoVida: 'adultez',
  fechaAtencion: hoyEnBogota(),
  profesional: { id: 'pr1', profesion: 'medicina', nombre: 'Juan Álvarez' },
  contratoId: 'c1',
  modalidadContrato: 'evento',
  cobroConcepto: 'cuota_moderadora',
  cobroValor: 4700,
  cobroMotivo: 'Contributivo · cotizante · rango B',
};

const PROFESIONALES = [
  { id: 'pr1', profesion: 'medicina', especialidad: null, nombre: 'Juan Álvarez' },
  { id: 'pr2', profesion: 'enfermeria', especialidad: null, nombre: 'Marta Ruiz' },
];
const CONTRATO = { id: 'c1', numero: 'CT-001', modalidad: 'evento', epsCodigo: 'EPS001' };

function rutasActivacion(contratos: unknown[], extra: Record<string, Ruta> = {}) {
  return {
    'GET /admisiones/ad1': { status: 200, body: REGISTRADA },
    'GET /admisiones/ad1/soportes': { status: 200, body: [] },
    'GET /profesionales': { status: 200, body: PROFESIONALES },
    'GET /admisiones/ad1/contratos': { status: 200, body: contratos },
    'GET /pacientes/p1/capita': { status: 200, body: { enCapita: false, motivo: 'La EPS no tiene contrato de cápita vigente en esta sede.' } },
    ...extra,
  };
}

function abrir(ruta: string) {
  window.history.pushState({}, '', ruta);
  render(<App />);
}

describe('admissions (T9)', () => {
  beforeEach(() => session.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('registers an admission from the patient card and opens it', async () => {
    const calls = apiFalsa(PERMISOS, {
      'GET /pacientes': { status: 200, body: PACIENTE },
      'POST /admisiones': { status: 201, body: REGISTRADA },
      ...rutasActivacion([CONTRATO]),
    });
    abrir('/pacientes?tipoDoc=CC&numDoc=1020304050');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /registrar admisión/i }));

    expect(await screen.findByRole('heading', { name: 'Admisión de Laura Gómez' })).toBeInTheDocument();
    expect(screen.getByText('Registrada')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /admisiones')?.body).toEqual({ pacienteId: 'p1' });
  });

  it('activates an admission: life course preview, single contract, then the settlement', async () => {
    const calls = apiFalsa(
      PERMISOS,
      rutasActivacion([CONTRATO], { 'POST /admisiones/ad1/activar': { status: 200, body: ACTIVADA } }),
    );
    abrir('/admisiones/ad1');
    const user = userEvent.setup();
    const form = await screen.findByRole('form', { name: 'Activar admisión' });

    expect(within(form).getByRole('group', { name: 'Datos de la atención' })).toBeInTheDocument();
    expect(within(form).getByRole('region', { name: 'Antes de activar' })).toBeInTheDocument();
    expect(within(form).getByLabelText('Fecha de atención')).toBeRequired();
    expect(within(form).getByText('Adultez')).toBeInTheDocument();
    expect(await within(form).findByText(/CT-001/)).toBeInTheDocument();
    expect(within(form).getByText('La EPS no tiene contrato de cápita vigente en esta sede.')).toBeInTheDocument();

    await user.selectOptions(within(form).getByLabelText('Tipo de atención'), 'consulta_externa');
    await user.selectOptions(await within(form).findByLabelText('Profesional'), 'pr1');
    await user.click(within(form).getByRole('button', { name: /activar/i }));

    expect(await screen.findByText('Activada')).toBeInTheDocument();
    expect(screen.getByText(/4\.700/)).toBeInTheDocument();
    expect(screen.getByText('Contributivo · cotizante · rango B')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /admisiones/ad1/activar')?.body).toEqual({
      tipoAtencion: 'consulta_externa',
      profesionalId: 'pr1',
      fechaAtencion: hoyEnBogota(),
      contratoId: 'c1',
    });
  });

  it('asks to choose when several contracts are in force', async () => {
    const calls = apiFalsa(PERMISOS, rutasActivacion([CONTRATO, { ...CONTRATO, id: 'c2', numero: 'CT-002' }]));
    abrir('/admisiones/ad1');
    const user = userEvent.setup();
    const form = await screen.findByRole('form', { name: 'Activar admisión' });
    await user.selectOptions(within(form).getByLabelText('Tipo de atención'), 'ruta_pym');
    await user.selectOptions(await within(form).findByLabelText('Profesional'), 'pr2');
    await within(form).findByRole('option', { name: /CT-002/ });
    await user.click(within(form).getByRole('button', { name: /activar/i }));

    expect(await within(form).findByText('Elija el contrato.')).toBeInTheDocument();
    expect(within(form).getByLabelText('Contrato aplicable')).toBeRequired();
    expect(within(form).getByLabelText('Contrato aplicable')).toHaveAccessibleDescription('Elija el contrato.');
    expect(calls.some((c) => c.key === 'POST /admisiones/ad1/activar')).toBe(false);
  });

  it('does not show the particular preview when the attention date is missing', async () => {
    const calls = apiFalsa(PERMISOS, rutasActivacion([]));
    abrir('/admisiones/ad1');
    const user = userEvent.setup();
    const form = await screen.findByRole('form', { name: 'Activar admisión' });
    expect(await within(form).findByText('Sin contrato vigente: se atiende como particular.')).toBeInTheDocument();

    await user.clear(within(form).getByLabelText('Fecha de atención'));

    expect(within(form).getByText('Seleccione una fecha válida para consultar los contratos.')).toBeInTheDocument();
    expect(within(form).queryByText(/se atiende como particular/)).not.toBeInTheDocument();
    await user.click(within(form).getByRole('button', { name: 'Activar' }));
    expect(within(form).getByLabelText('Fecha de atención')).toHaveAttribute('aria-invalid', 'true');
    expect(calls.some((c) => c.key === 'POST /admisiones/ad1/activar')).toBe(false);
  });

  it('never activates as particular when the contracts could not be checked', async () => {
    const calls = apiFalsa(
      PERMISOS,
      rutasActivacion([], { 'GET /admisiones/ad1/contratos': { status: 500, body: { message: 'Error interno.' } } }),
    );
    abrir('/admisiones/ad1');
    const user = userEvent.setup();
    const form = await screen.findByRole('form', { name: 'Activar admisión' });
    await user.selectOptions(within(form).getByLabelText('Tipo de atención'), 'consulta_externa');
    await user.selectOptions(await within(form).findByLabelText('Profesional'), 'pr1');
    expect(await within(form).findByText('No se pudieron consultar los contratos.', {}, { timeout: 4000 })).toBeInTheDocument();
    expect(within(form).queryByText(/se atiende como particular/)).not.toBeInTheDocument();
    await user.click(within(form).getByRole('button', { name: /activar/i }));

    expect(await within(form).findByText('Consulte de nuevo los contratos antes de activar.')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /admisiones/ad1/activar')).toBe(false);
  });

  it('forgets the chosen contract when the date changes', async () => {
    const otro = { ...CONTRATO, id: 'c2', numero: 'CT-002' };
    const calls = apiFalsa(PERMISOS, rutasActivacion([CONTRATO, otro]));
    abrir('/admisiones/ad1');
    const user = userEvent.setup();
    const form = await screen.findByRole('form', { name: 'Activar admisión' });
    await user.selectOptions(within(form).getByLabelText('Tipo de atención'), 'consulta_externa');
    await user.selectOptions(await within(form).findByLabelText('Profesional'), 'pr1');
    await within(form).findByRole('option', { name: /CT-002/ });
    await user.selectOptions(within(form).getByLabelText('Contrato aplicable'), 'c2');

    const [y, m, d] = hoyEnBogota().split('-').map(Number);
    const manana = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
    await user.clear(within(form).getByLabelText('Fecha de atención'));
    await user.type(within(form).getByLabelText('Fecha de atención'), manana);
    await within(form).findByRole('option', { name: /CT-002/ });
    await user.click(within(form).getByRole('button', { name: /activar/i }));

    expect(await within(form).findByText('Elija el contrato.')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /admisiones/ad1/activar')).toBe(false);
  });

  it('requires a cancellation reason of at least 5 characters, and offers no-show only when activated', async () => {
    const calls = apiFalsa(PERMISOS, rutasActivacion([CONTRATO]));
    abrir('/admisiones/ad1');
    const user = userEvent.setup();
    await screen.findByRole('form', { name: 'Activar admisión' });
    expect(screen.queryByRole('button', { name: 'No asistió' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Anular' }));
    await user.type(screen.getByLabelText('Motivo de anulación'), 'abc');
    await user.click(screen.getByRole('button', { name: 'Confirmar anulación' }));

    expect(screen.getByText('Escriba el motivo (mínimo 5 caracteres).')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /admisiones/ad1/anular')).toBe(false);
  });

  it('cancels an admission with a reason', async () => {
    const calls = apiFalsa(PERMISOS, {
      'GET /admisiones/ad1': { status: 200, body: ACTIVADA },
      'GET /admisiones/ad1/soportes': { status: 200, body: [] },
      'POST /admisiones/ad1/anular': (body) => ({
        status: 200,
        body: { ...ACTIVADA, estado: 'anulada', motivoAnulacion: (body as { motivo: string }).motivo },
      }),
    });
    abrir('/admisiones/ad1');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Anular' }));
    await user.type(screen.getByLabelText('Motivo de anulación'), 'Paciente se retiró');
    await user.click(screen.getByRole('button', { name: 'Confirmar anulación' }));

    expect(await screen.findByText('Anulada')).toBeInTheDocument();
    expect(screen.getByText('Paciente se retiró')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /admisiones/ad1/anular')?.body).toEqual({ motivo: 'Paciente se retiró' });
  });

  it('marks a no-show on an activated admission', async () => {
    const calls = apiFalsa(PERMISOS, {
      'GET /admisiones/ad1': { status: 200, body: ACTIVADA },
      'GET /admisiones/ad1/soportes': { status: 200, body: [] },
      'POST /admisiones/ad1/no-asistio': { status: 200, body: { ...ACTIVADA, estado: 'no_asistio' } },
    });
    abrir('/admisiones/ad1');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'No asistió' }));
    await user.click(screen.getByRole('button', { name: 'Confirmar inasistencia' }));

    expect(await screen.findByText('No asistió', { selector: 'span' })).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /admisiones/ad1/no-asistio')).toBe(true);
  });
});
