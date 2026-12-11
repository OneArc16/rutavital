import { generarCupos } from './cupos.js';

const horario = {
  diaSemana: 1,
  horaInicio: '08:00',
  horaFin: '09:00',
  duracionMinutos: 20,
  vigenteDesde: '2027-01-01',
  vigenteHasta: null as string | null,
};
const ahora = new Date('2026-12-31T00:00:00Z');
/** 2027-03-01 is a Monday; 08:00 in Bogotá is 13:00Z. */
const lunes = '2027-03-01';

describe('slots (citas T3: S3)', () => {
  it("splits each schedule into slots of its length, in Bogotá time, on the schedule's weekday only", () => {
    const cupos = generarCupos({ horarios: [horario], bloqueos: [], ocupados: [], desde: lunes, hasta: '2027-03-02', ahora });
    expect(cupos.map((c) => [c.inicio.toISOString(), c.fin.toISOString()])).toEqual([
      ['2027-03-01T13:00:00.000Z', '2027-03-01T13:20:00.000Z'],
      ['2027-03-01T13:20:00.000Z', '2027-03-01T13:40:00.000Z'],
      ['2027-03-01T13:40:00.000Z', '2027-03-01T14:00:00.000Z'],
    ]);
  });

  it('drops a trailing remainder shorter than a slot', () => {
    const cupos = generarCupos({ horarios: [{ ...horario, horaFin: '09:10' }], bloqueos: [], ocupados: [], desde: lunes, hasta: lunes, ahora });
    expect(cupos).toHaveLength(3);
  });

  it('respects the validity of the schedule', () => {
    const vencido = { ...horario, vigenteHasta: '2027-02-28' };
    expect(generarCupos({ horarios: [vencido], bloqueos: [], ocupados: [], desde: lunes, hasta: lunes, ahora })).toEqual([]);
    const futuro = { ...horario, vigenteDesde: '2027-03-02' };
    expect(generarCupos({ horarios: [futuro], bloqueos: [], ocupados: [], desde: lunes, hasta: lunes, ahora })).toEqual([]);
  });

  it('removes slots that touch a block', () => {
    const bloqueos = [{ desde: new Date('2027-03-01T13:10:00Z'), hasta: new Date('2027-03-01T13:30:00Z') }];
    const cupos = generarCupos({ horarios: [horario], bloqueos, ocupados: [], desde: lunes, hasta: lunes, ahora });
    expect(cupos.map((c) => c.inicio.toISOString())).toEqual(['2027-03-01T13:40:00.000Z']);
  });

  it('marks slots that overlap an active appointment as taken, whatever its start', () => {
    // An appointment 08:10–08:30 (made with another slot length) takes the 08:00 and 08:20 slots.
    const ocupados = [{ inicio: new Date('2027-03-01T13:10:00Z'), fin: new Date('2027-03-01T13:30:00Z') }];
    const cupos = generarCupos({ horarios: [horario], bloqueos: [], ocupados, desde: lunes, hasta: lunes, ahora });
    expect(cupos.map((c) => c.libre)).toEqual([false, false, true]);
  });

  it('marks slots with an active appointment as taken', () => {
    const ocupados = [{ inicio: new Date('2027-03-01T13:20:00Z'), fin: new Date('2027-03-01T13:40:00Z') }];
    const cupos = generarCupos({ horarios: [horario], bloqueos: [], ocupados, desde: lunes, hasta: lunes, ahora });
    expect(cupos.map((c) => c.libre)).toEqual([true, false, true]);
  });

  it('only offers slots that have not started yet', () => {
    const cupos = generarCupos({ horarios: [horario], bloqueos: [], ocupados: [], desde: lunes, hasta: lunes, ahora: new Date('2027-03-01T13:25:00Z') });
    expect(cupos.map((c) => c.inicio.toISOString())).toEqual(['2027-03-01T13:40:00.000Z']);
  });

  it('orders slots of several schedules by time and covers Sunday as weekday 7', () => {
    const domingo = { ...horario, diaSemana: 7, horaInicio: '07:00', horaFin: '07:20' };
    const cupos = generarCupos({ horarios: [horario, domingo], bloqueos: [], ocupados: [], desde: '2027-02-28', hasta: lunes, ahora });
    expect(cupos[0].inicio.toISOString()).toBe('2027-02-28T12:00:00.000Z');
    expect(cupos).toHaveLength(4);
  });
});
