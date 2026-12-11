import { esFestivo, festivosDe } from './festivos.js';

describe('Colombian holidays (Ley 51 de 1983)', () => {
  it('lists the 18 holidays of 2026 with their names', () => {
    expect(festivosDe(2026).map((f) => f.fecha)).toEqual([
      '2026-01-01',
      '2026-01-12',
      '2026-03-23',
      '2026-04-02',
      '2026-04-03',
      '2026-05-01',
      '2026-05-18',
      '2026-06-08',
      '2026-06-15',
      '2026-06-29',
      '2026-07-20',
      '2026-08-07',
      '2026-08-17',
      '2026-10-12',
      '2026-11-02',
      '2026-11-16',
      '2026-12-08',
      '2026-12-25',
    ]);
    expect(festivosDe(2026).find((f) => f.fecha === '2026-04-03')?.nombre).toBe('Viernes Santo');
  });

  it('moves Emiliani holidays to the next Monday and keeps fixed ones on their date', () => {
    // 2027: Easter is March 28; Jan 6 is a Wednesday → Monday Jan 11; July 20 stays on a Tuesday.
    const f2027 = festivosDe(2027).map((f) => f.fecha);
    expect(f2027).toContain('2027-01-11');
    expect(f2027).toContain('2027-03-25');
    expect(f2027).toContain('2027-07-20');
    expect(f2027).not.toContain('2027-01-06');
  });

  it('answers whether a date is a holiday', () => {
    expect(esFestivo('2026-12-08')).toBe(true);
    expect(esFestivo('2026-12-09')).toBe(false);
  });
});
