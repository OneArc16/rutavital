import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { notificar } from '../lib/notificar';
import { Notificaciones } from './Notificaciones';

describe('RutaVital notifications (Sonner)', () => {
  it('shows a success notification with its title, description and type', async () => {
    render(<Notificaciones />);
    act(() => {
      notificar.exito('Cita asignada', 'Laura Gómez · 9 dic. 2026, 8:00 a. m.');
    });
    const titulo = await screen.findByText('Cita asignada');
    expect(screen.getByText('Laura Gómez · 9 dic. 2026, 8:00 a. m.')).toBeInTheDocument();
    expect(titulo.closest('[data-sonner-toast]')).toHaveAttribute('data-type', 'success');
  });

  it('shows errors and warnings with their own type, and can be closed', async () => {
    render(<Notificaciones />);
    act(() => {
      notificar.error('No se pudo guardar');
      notificar.aviso('Revise los datos');
    });
    expect((await screen.findByText('No se pudo guardar')).closest('[data-sonner-toast]')).toHaveAttribute('data-type', 'error');
    expect(screen.getByText('Revise los datos').closest('[data-sonner-toast]')).toHaveAttribute('data-type', 'warning');
    expect(screen.getAllByRole('button', { name: /cerrar/i }).length).toBeGreaterThan(0);
  });
});
