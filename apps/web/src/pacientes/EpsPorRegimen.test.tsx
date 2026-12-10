import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { session } from '../lib/api';
import { apiFalsa } from '../test/api-falsa';

const POR_REGIMEN: Record<string, { codigo: string; nombre: string }[]> = {
  contributivo: [{ codigo: 'EPS037', nombre: 'NUEVA EPS' }],
  subsidiado: [{ codigo: 'EPSS37', nombre: 'NUEVA EPS' }],
};

describe('EPS by regime in the patient form (T9)', () => {
  beforeEach(() => session.clear());
  afterEach(() => vi.unstubAllGlobals());

  it("lists only the EPS of the chosen regime, with their code, and forgets the choice when the regime changes", async () => {
    const calls = apiFalsa(['paciente.leer', 'paciente.crear'], {
      'GET /catalogos/eps': (_body, url) => ({ status: 200, body: POR_REGIMEN[new URL(url, 'http://x').searchParams.get('regimen') ?? ''] ?? [] }),
    });
    window.history.pushState({}, '', '/pacientes/nuevo?tipoDoc=CC&numDoc=1234');
    render(<App />);
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: 'Registrar paciente' });

    await user.selectOptions(screen.getByLabelText(/^Régimen/), 'subsidiado');
    const eps = await screen.findByLabelText(/^EPS/);
    await within(eps).findByRole('option', { name: 'NUEVA EPS · EPSS37' });
    await user.selectOptions(eps, 'EPSS37');
    expect(eps).toHaveValue('EPSS37');

    await user.selectOptions(screen.getByLabelText(/^Régimen/), 'contributivo');
    await within(screen.getByLabelText(/^EPS/)).findByRole('option', { name: 'NUEVA EPS · EPS037' });
    expect(screen.getByLabelText(/^EPS/)).toHaveValue('');
    expect(calls.filter((c) => c.key === 'GET /catalogos/eps').map((c) => c.url)).toEqual(
      expect.arrayContaining(['/catalogos/eps?regimen=subsidiado', '/catalogos/eps?regimen=contributivo']),
    );
  });
});
