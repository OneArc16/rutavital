import { generarIntervalos } from './cupos.js';

const lunesManana = { diaSemana: 1, horaInicio: '08:00', horaFin: '09:00' };
const ahora = new Date('2026-12-31T00:00:00Z');
/** 2027-03-01 is a Monday; 08:00 in Bogotá is 13:00Z. */
const lunes = '2027-03-01';
const generar = (extra: Partial<Parameters<typeof generarIntervalos>[0]> = {}) =>
  generarIntervalos({ bloques: [lunesManana], duracionMinutos: 20, desde: lunes, hasta: lunes, bloqueos: [], ahora, ...extra });
const iso = (xs: { inicio: Date }[]) => xs.map((x) => x.inicio.toISOString());

describe('slot intervals from a work schedule (citas S8)', () => {
  it("splits each block into slots of the chosen length, in Bogotá time, on the block's weekday only", () => {
    expect(generar({ hasta: '2027-03-02' }).map((c) => [c.inicio.toISOString(), c.fin.toISOString()])).toEqual([
      ['2027-03-01T13:00:00.000Z', '2027-03-01T13:20:00.000Z'],
      ['2027-03-01T13:20:00.000Z', '2027-03-01T13:40:00.000Z'],
      ['2027-03-01T13:40:00.000Z', '2027-03-01T14:00:00.000Z'],
    ]);
  });

  it('uses every block of the day and drops a remainder shorter than a slot', () => {
    const tarde = { diaSemana: 1, horaInicio: '13:00', horaFin: '13:50' };
    expect(iso(generar({ bloques: [lunesManana, tarde], duracionMinutos: 30 }))).toEqual([
      '2027-03-01T13:00:00.000Z',
      '2027-03-01T13:30:00.000Z',
      '2027-03-01T18:00:00.000Z',
    ]);
  });

  it('leaves out slots that touch a block and slots that already started', () => {
    const bloqueos = [{ desde: new Date('2027-03-01T13:10:00Z'), hasta: new Date('2027-03-01T13:30:00Z') }];
    expect(iso(generar({ bloqueos }))).toEqual(['2027-03-01T13:40:00.000Z']);
    expect(iso(generar({ ahora: new Date('2027-03-01T13:25:00Z') }))).toEqual(['2027-03-01T13:40:00.000Z']);
  });

  it('covers Sunday as weekday 7 and sorts by time', () => {
    const domingo = { diaSemana: 7, horaInicio: '07:00', horaFin: '07:20' };
    const r = generar({ bloques: [lunesManana, domingo], desde: '2027-02-28' });
    expect(r[0].inicio.toISOString()).toBe('2027-02-28T12:00:00.000Z');
    expect(r).toHaveLength(4);
  });
});
