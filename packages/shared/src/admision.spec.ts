import { cursoDeVida, puedeTransitar, TRANSICIONES_ADMISION } from './admision.js';

describe('cursoDeVida (S3: computed, never chosen by hand)', () => {
  const en = '2026-12-08';
  it.each([
    ['2026-12-08', 'primera_infancia'], // newborn
    ['2020-12-09', 'primera_infancia'], // 5 years, 11 months, 29 days
    ['2020-12-08', 'infancia'], // 6th birthday
    ['2014-12-09', 'infancia'], // 11 years and 364 days
    ['2014-12-08', 'adolescencia'],
    ['2008-12-09', 'adolescencia'],
    ['2008-12-08', 'juventud'],
    ['1997-12-09', 'juventud'], // 28 years
    ['1997-12-08', 'adultez'], // 29th birthday
    ['1966-12-09', 'adultez'], // 59 years
    ['1966-12-08', 'vejez'], // 60th birthday
    ['1930-01-01', 'vejez'],
  ])('born %s → %s', (nacimiento, esperado) => {
    expect(cursoDeVida(nacimiento, en)).toBe(esperado);
  });

  it('uses the attention date, not today', () => {
    expect(cursoDeVida('2008-12-20', '2026-12-19')).toBe('adolescencia');
    expect(cursoDeVida('2008-12-20', '2026-12-20')).toBe('juventud');
  });

  it('rejects an attention before birth', () => {
    expect(() => cursoDeVida('2026-12-10', '2026-12-08')).toThrow('La fecha de atención es anterior al nacimiento.');
  });
});

describe('admission state machine (S1: one direction only)', () => {
  it('follows the plan diagram', () => {
    expect(TRANSICIONES_ADMISION).toEqual({
      registrada: ['activada', 'anulada'],
      activada: ['en_atencion', 'anulada', 'no_asistio'],
      en_atencion: ['cerrada'],
      cerrada: [],
      anulada: [],
      no_asistio: [],
    });
  });

  it('allows cancelling or no-show only before the professional opens the attention', () => {
    expect(puedeTransitar('registrada', 'anulada')).toBe(true);
    expect(puedeTransitar('activada', 'no_asistio')).toBe(true);
    expect(puedeTransitar('en_atencion', 'anulada')).toBe(false);
    expect(puedeTransitar('registrada', 'no_asistio')).toBe(false);
  });

  it('never goes back or skips steps', () => {
    expect(puedeTransitar('activada', 'registrada')).toBe(false);
    expect(puedeTransitar('registrada', 'en_atencion')).toBe(false);
    expect(puedeTransitar('cerrada', 'en_atencion')).toBe(false);
  });
});
