import { edadEnAnios, esFechaValida } from './fechas.js';

describe('edadEnAnios', () => {
  it('counts completed years', () => {
    expect(edadEnAnios('2008-05-10', '2026-05-09')).toBe(17);
    expect(edadEnAnios('2008-05-10', '2026-05-10')).toBe(18);
  });

  it('handles 29 February birthdays (turns a year older on 1 March in common years)', () => {
    expect(edadEnAnios('2008-02-29', '2026-02-28')).toBe(17);
    expect(edadEnAnios('2008-02-29', '2026-03-01')).toBe(18);
    expect(edadEnAnios('2008-02-29', '2028-02-29')).toBe(20);
  });

  it('is zero on the birth date', () => {
    expect(edadEnAnios('2026-12-07', '2026-12-07')).toBe(0);
  });
});

describe('esFechaValida', () => {
  it('accepts real calendar dates only', () => {
    expect(esFechaValida('2024-02-29')).toBe(true);
    expect(esFechaValida('2026-02-29')).toBe(false);
    expect(esFechaValida('2026-13-01')).toBe(false);
    expect(esFechaValida('07/12/2026')).toBe(false);
  });
});
