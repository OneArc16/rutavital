import { hoyEnBogota } from '@rutavital/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { session } from '../lib/api';
import { apiFalsa } from '../test/api-falsa';

const PERMISOS = ['hc.leer', 'hc.escribir'];
const [anio] = hoyEnBogota().split('-').map(Number);

const admision = (id: string, nombres: string, extra: object = {}) => ({
  id,
  estado: 'activada',
  pacienteId: `p-${id}`,
  tipoAtencion: 'ruta_pym',
  cursoVida: 'primera_infancia',
  fechaAtencion: hoyEnBogota(),
  profesional: { id: 'pr1', profesion: 'medicina', nombre: 'Juan Álvarez' },
  paciente: { id: `p-${id}`, tipoDoc: 'RC', numDoc: `1${id}`, primerApellido: 'Pérez', primerNombre: nombres, fechaNacimiento: `${anio - 3}-01-01` },
  ...extra,
});

const SOFIA = admision('a1', 'Sofía');
const TOMAS = admision('a2', 'Tomás', {
  estado: 'en_atencion',
  tipoAtencion: 'consulta_externa',
  cursoVida: 'vejez',
  paciente: { id: 'p-a2', tipoDoc: 'CC', numDoc: '12', primerApellido: 'Vélez', primerNombre: 'Tomás', fechaNacimiento: `${anio - 70}-01-01` },
});

function abrir() {
  window.history.pushState({}, '', '/bandeja');
  render(<App />);
}

describe("professional's tray (T9)", () => {
  beforeEach(() => session.clear());
  afterEach(() => vi.unstubAllGlobals());

  it("shows today's patients in arrival order with life course, attention type and state", async () => {
    apiFalsa(PERMISOS, { 'GET /bandeja': { status: 200, body: [SOFIA, TOMAS] } });
    abrir();
    expect(await screen.findByRole('heading', { name: 'Mi bandeja', level: 1 })).toBeInTheDocument();
    const filas = await screen.findAllByRole('listitem');
    expect(screen.getByText('2 atenciones')).toBeInTheDocument();
    expect(within(filas[0]).getByText('Sofía Pérez')).toBeInTheDocument();
    expect(within(filas[0]).getByText(/RC 1a1 · 3 años/)).toBeInTheDocument();
    expect(within(filas[0]).getByText('Primera infancia')).toBeInTheDocument();
    expect(within(filas[0]).getByText('Ruta PyM')).toBeInTheDocument();
    expect(within(filas[1]).getByText('Tomás Vélez')).toBeInTheDocument();
    expect(within(filas[1]).getByText('En atención')).toBeInTheDocument();
  });

  it('says when nobody is waiting', async () => {
    apiFalsa(PERMISOS, { 'GET /bandeja': { status: 200, body: [] } });
    abrir();
    expect(await screen.findByText('No tiene pacientes activados para hoy.')).toBeInTheDocument();
  });

  it('explains when the user is not registered as a professional', async () => {
    apiFalsa(PERMISOS, { 'GET /bandeja': { status: 403, body: { message: 'Su usuario no está registrado como profesional.' } } });
    abrir();
    expect(await screen.findByRole('alert')).toHaveTextContent('Su usuario no está registrado como profesional.');
  });

  it("opens a patient's supports read-only", async () => {
    const calls = apiFalsa(PERMISOS, {
      'GET /bandeja': { status: 200, body: [SOFIA] },
      'GET /admisiones/a1/soportes': {
        status: 200,
        body: [{ id: 's1', tipo: 'orden', nombreOriginal: 'orden.pdf', contentType: 'application/pdf', tamanoBytes: 2048, subidoEn: '2026-12-09T14:00:00.000Z' }],
      },
    });
    abrir();
    const user = userEvent.setup();
    const boton = await screen.findByRole('button', { name: 'Ver soportes de Sofía Pérez' });
    expect(screen.getByText('1 atención')).toBeInTheDocument();
    expect(boton).toHaveAttribute('aria-expanded', 'false');
    const panel = document.getElementById(boton.getAttribute('aria-controls') ?? '');
    expect(panel).not.toBeNull();
    expect(panel).not.toBeVisible();
    expect(calls.some((c) => c.key === 'GET /admisiones/a1/soportes')).toBe(false);

    await user.click(boton);
    expect(boton).toHaveAttribute('aria-expanded', 'true');
    expect(panel).toBeVisible();

    const soportes = await screen.findByRole('region', { name: 'Soportes' });
    expect(await within(soportes).findByText('orden.pdf')).toBeInTheDocument();
    expect(within(soportes).queryByRole('button', { name: 'Subir soporte' })).not.toBeInTheDocument();
    expect(calls.some((c) => c.key === 'GET /admisiones/a1/soportes')).toBe(true);

    await user.click(boton);
    expect(boton).toHaveAttribute('aria-expanded', 'false');
    expect(panel).not.toBeVisible();
  });
});
