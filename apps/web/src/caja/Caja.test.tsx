import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { session } from '../lib/api';
import { apiFalsa, type Ruta } from '../test/api-falsa';

const PERMISOS = ['caja.recaudar', 'admision.gestionar'];
const LAURA = { tipoDoc: 'CC', numDoc: '1020304050', primerApellido: 'Gómez' , primerNombre: 'Laura'};

const POR_COBRAR = {
  admisionId: 'ad1',
  tipoAtencion: 'consulta_externa',
  cobroConcepto: 'cuota_moderadora',
  cobroValor: 4700,
  cobroPendiente: false,
  cobroMotivo: 'Contributivo · cotizante · rango B',
  paciente: LAURA,
};
const PENDIENTE = {
  admisionId: 'ad2',
  tipoAtencion: 'consulta_externa',
  cobroConcepto: 'cuota_moderadora',
  cobroValor: null,
  cobroPendiente: true,
  cobroMotivo: 'Falta el rango de ingreso del paciente.',
  paciente: { tipoDoc: 'CC', numDoc: '99', primerApellido: 'Ruiz' , primerNombre: 'Pedro'},
};
const vacio = { cantidad: 0, total: 0 };
const RESUMEN = {
  fecha: '2026-12-09',
  porMedio: { efectivo: { cantidad: 1, total: 4700 }, transferencia_qr: vacio, datafono: vacio },
  anulados: vacio,
  totalEfectivo: 4700,
  totalElectronico: 0,
  total: 4700,
  cierre: null,
};
const RECIBO = {
  id: 'r1',
  recibo: 'RC-000007',
  numeroRecibo: 7,
  admisionId: 'ad1',
  concepto: 'cuota_moderadora',
  valor: 4700,
  medioPago: 'efectivo',
  estado: 'vigente',
  fecha: '2026-12-09T15:30:00.000Z',
  motivoAnulacion: null,
  paciente: LAURA,
};
const RECIBO_COMPLETO = {
  ...RECIBO,
  sede: { id: 'a', nombre: 'Sede Centro', codigoHabilitacionReps: '910010000101', institucion: { razonSocial: 'IPS Demo SAS', nit: '900123456-7' } },
  cajero: { nombre: 'Ana Admisiones' },
};

function caja(extra: Record<string, Ruta> = {}) {
  return apiFalsa(PERMISOS, {
    'GET /caja/pendientes': { status: 200, body: [POR_COBRAR, PENDIENTE] },
    'GET /caja/resumen': { status: 200, body: RESUMEN },
    'GET /caja/recibos': { status: 200, body: [RECIBO] },
    ...extra,
  });
}

async function abrirCaja() {
  window.history.pushState({}, '', '/caja');
  render(<App />);
  return screen.findByRole('heading', { name: 'Caja', level: 1 });
}

describe('cash desk (T9)', () => {
  beforeEach(() => session.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('collects a pending cuota and opens the printable receipt', async () => {
    const calls = caja({
      'POST /admisiones/ad1/recaudo': { status: 201, body: RECIBO },
      'GET /recaudos/r1': { status: 200, body: RECIBO_COMPLETO },
    });
    await abrirCaja();
    const user = userEvent.setup();
    const porCobrar = await screen.findByRole('region', { name: 'Por cobrar' });
    const fila = (await within(porCobrar).findByText('Laura Gómez')).closest('li')!;
    expect(within(porCobrar).getByText('2 admisiones')).toBeInTheDocument();
    expect(within(fila).getByRole('heading', { name: 'Laura Gómez' })).toBeInTheDocument();
    expect(within(fila).getByText('CC 1020304050')).toBeInTheDocument();
    expect(within(fila).getByText('Valor a cobrar')).toBeInTheDocument();
    expect(within(fila).getByText(/4\.700/)).toBeInTheDocument();
    await user.selectOptions(within(fila).getByLabelText('Medio de pago'), 'datafono');
    await user.click(within(fila).getByRole('button', { name: 'Cobrar' }));

    expect(await screen.findByRole('heading', { name: 'Recibo RC-000007' })).toBeInTheDocument();
    expect(screen.getByText('IPS Demo SAS')).toBeInTheDocument();
    expect(screen.getByText('CC 1020304050 · Laura Gómez')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /imprimir/i })).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /admisiones/ad1/recaudo')?.body).toEqual({ medioPago: 'datafono' });
  });

  it('shows why a settlement is pending and exonerates it with a justification', async () => {
    const calls = caja({ 'POST /admisiones/ad2/exonerar': { status: 200, body: { id: 'ad2', cobroExonerado: true } } });
    await abrirCaja();
    const user = userEvent.setup();
    const porCobrar = await screen.findByRole('region', { name: 'Por cobrar' });
    const fila = (await within(porCobrar).findByText('Pedro Ruiz')).closest('li')!;
    expect(within(fila).getByText('Pendiente de liquidación')).toBeInTheDocument();
    expect(within(fila).getByText('Falta el rango de ingreso del paciente.')).toBeInTheDocument();
    expect(within(fila).queryByText('Valor a cobrar')).not.toBeInTheDocument();
    expect(within(fila).queryByRole('button', { name: 'Cobrar' })).not.toBeInTheDocument();

    await user.click(within(fila).getByRole('button', { name: 'Exonerar' }));
    await user.type(within(fila).getByLabelText('Justificación'), 'corta');
    await user.click(within(fila).getByRole('button', { name: 'Confirmar exoneración' }));
    expect(within(fila).getByText('Escriba la justificación (mínimo 10 caracteres).')).toBeInTheDocument();

    await user.type(within(fila).getByLabelText('Justificación'), ' por víctima del conflicto');
    await user.click(within(fila).getByRole('button', { name: 'Confirmar exoneración' }));
    await vi.waitFor(() => expect(calls.some((c) => c.key === 'POST /admisiones/ad2/exonerar')).toBe(true));
    expect(calls.find((c) => c.key === 'POST /admisiones/ad2/exonerar')?.body).toEqual({ justificacion: 'corta por víctima del conflicto' });
  });

  it('keeps the collection action disabled after cash closing', async () => {
    const calls = caja({
      'GET /caja/resumen': { status: 200, body: { ...RESUMEN, cierre: { totalEfectivo: 4700, efectivoContado: 4700, diferencia: 0, observaciones: null } } },
    });
    await abrirCaja();
    const porCobrar = await screen.findByRole('region', { name: 'Por cobrar' });
    const fila = (await within(porCobrar).findByText('Laura Gómez')).closest('li')!;
    expect(await within(fila).findByText('La caja de hoy está cerrada.')).toBeInTheDocument();

    const cobrar = within(fila).getByRole('button', { name: 'Cobrar' });
    expect(cobrar).toBeDisabled();
    await userEvent.click(cobrar);
    expect(calls.some((c) => c.key === 'POST /admisiones/ad1/recaudo')).toBe(false);
  });

  it('closes the cash with the counted cash and shows the difference', async () => {
    const calls = caja({
      'POST /caja/cierre': (body) => ({
        status: 201,
        body: { id: 'k1', fecha: '2026-12-09', totalEfectivo: 4700, efectivoContado: (body as { efectivoContado: number }).efectivoContado, diferencia: -700, observaciones: null },
      }),
    });
    await abrirCaja();
    const user = userEvent.setup();
    const resumen = await screen.findByRole('region', { name: 'Resumen del día' });
    expect(await within(resumen).findByText('Efectivo')).toBeInTheDocument();

    await user.type(within(resumen).getByLabelText('Efectivo contado'), '4000');
    await user.click(within(resumen).getByRole('button', { name: 'Cerrar caja' }));

    expect(await within(resumen).findByText(/Caja cerrada/)).toBeInTheDocument();
    expect(within(resumen).getByText(/-\$\s?700|−\$\s?700|\$\s?-700/)).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /caja/cierre')?.body).toEqual({ efectivoContado: 4000 });
  });

  it("annuls one of today's receipts with a reason", async () => {
    const calls = caja({ 'POST /recaudos/r1/anular': { status: 200, body: { ...RECIBO, estado: 'anulado', motivoAnulacion: 'Cobro duplicado' } } });
    await abrirCaja();
    const user = userEvent.setup();
    const recibos = await screen.findByRole('region', { name: 'Recibos de hoy' });
    const fila = (await within(recibos).findByText('RC-000007')).closest('li')!;
    await user.click(within(fila).getByRole('button', { name: 'Anular' }));
    await user.type(within(fila).getByLabelText('Motivo de anulación'), 'Cobro duplicado');
    await user.click(within(fila).getByRole('button', { name: 'Confirmar anulación' }));

    await vi.waitFor(() => expect(calls.some((c) => c.key === 'POST /recaudos/r1/anular')).toBe(true));
    expect(calls.find((c) => c.key === 'POST /recaudos/r1/anular')?.body).toEqual({ motivo: 'Cobro duplicado' });
  });
});
