import { planImport, type ExistingItem } from './import-plan.js';
import type { CatalogItem } from './catalog-file.js';

const item = (codigo: string, nombre: string, extra: Record<string, string> = {}): CatalogItem => ({
  codigo,
  nombre,
  extra,
  datos: null,
});
const existing = (codigo: string, nombre: string, activo = true): ExistingItem => ({
  codigo,
  nombre,
  extra: {},
  datos: null,
  activo,
});

describe('planImport (S6: catalogs are versioned, never deleted)', () => {
  it('creates new codes, updates changed ones and inactivates the missing ones', () => {
    const plan = planImport(
      [existing('A', 'Uno'), existing('B', 'Dos'), existing('C', 'Tres')],
      [item('A', 'Uno'), item('B', 'Dos corregido'), item('D', 'Cuatro')],
    );
    expect(plan.crear.map((i) => i.codigo)).toEqual(['D']);
    expect(plan.actualizar.map((i) => i.codigo)).toEqual(['B']);
    expect(plan.inactivar).toEqual(['C']);
    expect(plan.sinCambios).toBe(1);
  });

  it('reactivates a code that comes back', () => {
    const plan = planImport([existing('A', 'Uno', false)], [item('A', 'Uno')]);
    expect(plan.actualizar.map((i) => i.codigo)).toEqual(['A']);
    expect(plan.sinCambios).toBe(0);
  });

  it('does not inactivate a code that is already inactive', () => {
    expect(planImport([existing('A', 'Uno', false)], []).inactivar).toEqual([]);
  });

  it('detects changes in catalog-specific columns', () => {
    const plan = planImport(
      [{ ...existing('05001', 'Medellín'), extra: { departamentoCodigo: '05' } }],
      [item('05001', 'Medellín', { departamentoCodigo: '06' })],
    );
    expect(plan.actualizar).toHaveLength(1);
  });
});
