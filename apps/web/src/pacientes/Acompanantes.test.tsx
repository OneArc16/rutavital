import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { session } from '../lib/api';
import { apiFalsa } from '../test/api-falsa';

const PERMISOS = ['paciente.leer', 'paciente.editar'];
const ROSA = { id: 'ac1', nombre: 'Rosa Ríos', parentesco: 'madre', telefono: '3007654321', documento: null };
const MATEO = {
  id: 'p1',
  tipoDoc: 'TI',
  numDoc: '555',
  primerApellido: 'Ríos',
  primerNombre: 'Mateo',
  fechaNacimiento: '2018-04-10',
  edad: 8,
  esMenor: true,
  sexoBiologico: 'H',
  regimen: 'subsidiado',
  eps: { codigo: 'EPS001', nombre: 'EPS Demo' },
  municipio: { codigo: '05001', nombre: 'Medellín', departamentoNombre: 'Antioquia' },
  acompanantes: [ROSA],
};

async function abrirFicha() {
  window.history.pushState({}, '', '/pacientes?tipoDoc=TI&numDoc=555');
  render(<App />);
  return screen.findByRole('region', { name: 'Acompañantes' });
}

describe('companions after registration (T9)', () => {
  beforeEach(() => session.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('adds a companion with the shared rules', async () => {
    const calls = apiFalsa(PERMISOS, {
      'GET /pacientes': { status: 200, body: MATEO },
      'POST /pacientes/p1/acompanantes': (body) => ({
        status: 201,
        body: { ...MATEO, acompanantes: [ROSA, { id: 'ac2', documento: null, ...(body as object) }] },
      }),
    });
    const seccion = await abrirFicha();
    const user = userEvent.setup();
    await user.click(within(seccion).getByRole('button', { name: 'Agregar acompañante' }));
    await user.type(within(seccion).getByLabelText('Nombre'), 'Luis Ríos');
    await user.type(within(seccion).getByLabelText('Parentesco'), 'padre');
    await user.type(within(seccion).getByLabelText('Teléfono'), '12');
    await user.click(within(seccion).getByRole('button', { name: 'Guardar acompañante' }));
    expect(within(seccion).getByText('Teléfono no válido (7 a 15 dígitos).')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /pacientes/p1/acompanantes')).toBe(false);

    await user.clear(within(seccion).getByLabelText('Teléfono'));
    await user.type(within(seccion).getByLabelText('Teléfono'), '3109876543');
    await user.click(within(seccion).getByRole('button', { name: 'Guardar acompañante' }));

    expect(await within(seccion).findByText(/Luis Ríos/)).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /pacientes/p1/acompanantes')?.body).toEqual({
      nombre: 'Luis Ríos',
      parentesco: 'padre',
      telefono: '3109876543',
    });
  });

  it('deactivates a companion after confirming, never deleting it', async () => {
    const LUIS = { ...ROSA, id: 'ac2', nombre: 'Luis Ríos', parentesco: 'padre' };
    const calls = apiFalsa(PERMISOS, {
      'GET /pacientes': { status: 200, body: { ...MATEO, acompanantes: [ROSA, LUIS] } },
      'PATCH /pacientes/p1/acompanantes/ac2/desactivar': { status: 200, body: { ...MATEO, acompanantes: [ROSA] } },
    });
    const seccion = await abrirFicha();
    const user = userEvent.setup();
    await user.click(within(seccion).getByRole('button', { name: 'Desactivar a Luis Ríos' }));
    await user.click(within(seccion).getByRole('button', { name: 'Confirmar' }));

    await vi.waitFor(() => expect(within(seccion).queryByText(/Luis Ríos/)).not.toBeInTheDocument());
    expect(calls.some((c) => c.key === 'PATCH /pacientes/p1/acompanantes/ac2/desactivar')).toBe(true);
  });

  it("keeps a minor's only companion", async () => {
    apiFalsa(PERMISOS, { 'GET /pacientes': { status: 200, body: MATEO } });
    const seccion = await abrirFicha();
    expect(within(seccion).queryByRole('button', { name: /Desactivar/ })).not.toBeInTheDocument();
    expect(within(seccion).getByText('Un menor de edad debe conservar al menos un acompañante.')).toBeInTheDocument();
  });

  it('shows companions read-only without paciente.editar', async () => {
    apiFalsa(['paciente.leer'], { 'GET /pacientes': { status: 200, body: { ...MATEO, esMenor: false, acompanantes: [ROSA] } } });
    const seccion = await abrirFicha();
    expect(within(seccion).getByText(/Rosa Ríos/)).toBeInTheDocument();
    expect(within(seccion).queryByRole('button')).not.toBeInTheDocument();
  });
});
