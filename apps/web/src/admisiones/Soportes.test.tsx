import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { session } from '../lib/api';
import { apiFalsa } from '../test/api-falsa';

const PERMISOS = ['admision.gestionar'];
const ADMISION = {
  id: 'ad1',
  estado: 'activada',
  pacienteId: 'p1',
  tipoAtencion: 'consulta_externa',
  cursoVida: 'adultez',
  fechaAtencion: '2026-12-09',
  profesional: { id: 'pr1', profesion: 'medicina', nombre: 'Juan Álvarez' },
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
const ORDEN = {
  id: 's1',
  admisionId: 'ad1',
  tipo: 'orden',
  nombreOriginal: 'orden-medica.pdf',
  contentType: 'application/pdf',
  tamanoBytes: 245_760,
  subidoEn: '2026-12-09T14:00:00.000Z',
};

const pdf = (bytes = 1024, nombre = 'autorizacion.pdf', tipo = 'application/pdf') => new File([new Uint8Array(bytes)], nombre, { type: tipo });

async function abrir() {
  window.history.pushState({}, '', '/admisiones/ad1');
  render(<App />);
  return screen.findByRole('region', { name: 'Soportes' });
}

describe('admission supports (T9)', () => {
  beforeEach(() => session.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('lists the supports and uploads a new one', async () => {
    let lista = [ORDEN];
    const calls = apiFalsa(PERMISOS, {
      'GET /admisiones/ad1': { status: 200, body: ADMISION },
      'GET /admisiones/ad1/soportes': () => ({ status: 200, body: lista }),
      'POST /admisiones/ad1/soportes': () => {
        lista = [...lista, { ...ORDEN, id: 's2', tipo: 'autorizacion', nombreOriginal: 'autorizacion.pdf', tamanoBytes: 1024 }];
        return { status: 201, body: lista[1] };
      },
    });
    const soportes = await abrir();
    expect(await within(soportes).findByText('orden-medica.pdf')).toBeInTheDocument();
    expect(within(soportes).getByText(/Orden médica · 240 KB/)).toBeInTheDocument();

    const user = userEvent.setup();
    await user.selectOptions(within(soportes).getByLabelText('Tipo de soporte'), 'autorizacion');
    await user.upload(within(soportes).getByLabelText('Archivo'), pdf());
    await user.click(within(soportes).getByRole('button', { name: 'Subir soporte' }));

    expect(await within(soportes).findByText('autorizacion.pdf')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /admisiones/ad1/soportes')?.body).toEqual({
      tipo: 'autorizacion',
      archivo: { name: 'autorizacion.pdf', type: 'application/pdf', size: 1024 },
    });
  });

  it('checks type and size before uploading', async () => {
    const calls = apiFalsa(PERMISOS, {
      'GET /admisiones/ad1': { status: 200, body: ADMISION },
      'GET /admisiones/ad1/soportes': { status: 200, body: [] },
    });
    const soportes = await abrir();
    const user = userEvent.setup({ applyAccept: false });
    await user.upload(within(soportes).getByLabelText('Archivo'), pdf(10, 'nota.docx', 'application/msword'));
    await user.click(within(soportes).getByRole('button', { name: 'Subir soporte' }));
    expect(within(soportes).getByText('El archivo debe ser PDF, JPG o PNG.')).toBeInTheDocument();

    await user.upload(within(soportes).getByLabelText('Archivo'), pdf(10 * 1024 * 1024 + 1));
    await user.click(within(soportes).getByRole('button', { name: 'Subir soporte' }));
    expect(within(soportes).getByText('El archivo supera 10 MB.')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /admisiones/ad1/soportes')).toBe(false);
  });

  it('downloads a support through the API', async () => {
    const crear = vi.fn(() => 'blob:soporte');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: crear, revokeObjectURL: vi.fn() }));
    const calls = apiFalsa(PERMISOS, {
      'GET /admisiones/ad1': { status: 200, body: ADMISION },
      'GET /admisiones/ad1/soportes': { status: 200, body: [ORDEN] },
      'GET /admisiones/ad1/soportes/s1/archivo': { status: 200, body: '%PDF-' },
    });
    const soportes = await abrir();
    const user = userEvent.setup();
    await user.click(await within(soportes).findByRole('button', { name: 'Descargar orden-medica.pdf' }));

    await vi.waitFor(() => expect(crear).toHaveBeenCalled());
    expect(calls.some((c) => c.key === 'GET /admisiones/ad1/soportes/s1/archivo')).toBe(true);
  });

  it('keeps the list but offers no upload once the admission is closed for supports', async () => {
    apiFalsa(PERMISOS, {
      'GET /admisiones/ad1': { status: 200, body: { ...ADMISION, estado: 'anulada', motivoAnulacion: 'Se retiró' } },
      'GET /admisiones/ad1/soportes': { status: 200, body: [ORDEN] },
    });
    const soportes = await abrir();
    expect(await within(soportes).findByText('orden-medica.pdf')).toBeInTheDocument();
    expect(within(soportes).queryByRole('button', { name: 'Subir soporte' })).not.toBeInTheDocument();
  });
});
