import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { session } from '../lib/api';
import { apiFalsa } from '../test/api-falsa';

const POR_REGIMEN: Record<string, { codigo: string; nombre: string }[]> = {
  contributivo: [
    { codigo: 'EPS037', nombre: 'NUEVA EPS' },
    { codigo: 'EPS010', nombre: 'EPS SURA' },
  ],
  subsidiado: [
    { codigo: 'EPSS37', nombre: 'NUEVA EPS' },
    { codigo: 'ESSC62', nombre: 'ASMET SALUD' },
  ],
};

describe('EPS search in the patient form (T9)', () => {
  beforeEach(() => session.clear());
  afterEach(() => vi.unstubAllGlobals());

  function abrir() {
    const calls = apiFalsa(['paciente.leer', 'paciente.crear'], {
      'GET /catalogos/eps': (_body, url) => ({ status: 200, body: POR_REGIMEN[new URL(url, 'http://x').searchParams.get('regimen') ?? ''] ?? [] }),
    });
    window.history.pushState({}, '', '/pacientes/nuevo?tipoDoc=CC&numDoc=1234');
    render(<App />);
    return calls;
  }

  it("finds an EPS of the chosen regime by typing its name, ignoring accents and case", async () => {
    const calls = abrir();
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: 'Registrar paciente' });
    await user.selectOptions(screen.getByLabelText(/^Régimen/), 'subsidiado');

    await user.type(screen.getByRole('combobox', { name: /^EPS/ }), 'asmét');
    expect(await screen.findByRole('option', { name: 'ASMET SALUD · ESSC62' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /NUEVA EPS/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: 'ASMET SALUD · ESSC62' }));
    expect(screen.getByRole('combobox', { name: /^EPS/ })).toHaveValue('ASMET SALUD · ESSC62');
    expect(calls.map((c) => c.url)).toContain('/catalogos/eps?regimen=subsidiado');
  });

  it('finds it by code, and forgets the choice when the regime changes', async () => {
    abrir();
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: 'Registrar paciente' });
    await user.selectOptions(screen.getByLabelText(/^Régimen/), 'subsidiado');
    await user.type(screen.getByRole('combobox', { name: /^EPS/ }), 'epss3');
    await user.click(await screen.findByRole('option', { name: 'NUEVA EPS · EPSS37' }));

    await user.selectOptions(screen.getByLabelText(/^Régimen/), 'contributivo');
    expect(screen.getByRole('combobox', { name: /^EPS/ })).toHaveValue('');
    await user.type(screen.getByRole('combobox', { name: /^EPS/ }), 'nueva');
    expect(await screen.findByRole('option', { name: 'NUEVA EPS · EPS037' })).toBeInTheDocument();
  });
});
