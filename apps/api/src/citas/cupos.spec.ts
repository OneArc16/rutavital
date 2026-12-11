import { intervalosDePlan } from './cupos.js';

const ahora = new Date('2026-12-31T00:00:00Z');
/** 2027-03-01; 08:00 in Bogotá is 13:00Z. */
const dia = (bloques: { horaInicio: string; horaFin: string }[], duracionMinutos = 20) => ({ fecha: '2027-03-01', bloques, duracionMinutos });
const iso = (xs: { inicio: Date }[]) => xs.map((x) => x.inicio.toISOString());

describe('slot intervals from an agenda plan (citas S10)', () => {
  it("splits each date's blocks into slots of that date's minutes, in Bogotá time", () => {
    const r = intervalosDePlan([dia([{ horaInicio: '08:00', horaFin: '09:00' }])], [], ahora);
    expect(r.map((c) => [c.inicio.toISOString(), c.fin.toISOString()])).toEqual([
      ['2027-03-01T13:00:00.000Z', '2027-03-01T13:20:00.000Z'],
      ['2027-03-01T13:20:00.000Z', '2027-03-01T13:40:00.000Z'],
      ['2027-03-01T13:40:00.000Z', '2027-03-01T14:00:00.000Z'],
    ]);
  });

  it('uses every block of the date and drops a remainder shorter than a slot', () => {
    const plan = [dia([{ horaInicio: '08:00', horaFin: '09:00' }, { horaInicio: '13:00', horaFin: '13:50' }], 30)];
    expect(iso(intervalosDePlan(plan, [], ahora))).toEqual(['2027-03-01T13:00:00.000Z', '2027-03-01T13:30:00.000Z', '2027-03-01T18:00:00.000Z']);
  });

  it('leaves out slots that touch a block and slots that already started', () => {
    const plan = [dia([{ horaInicio: '08:00', horaFin: '09:00' }])];
    const bloqueos = [{ desde: new Date('2027-03-01T13:10:00Z'), hasta: new Date('2027-03-01T13:30:00Z') }];
    expect(iso(intervalosDePlan(plan, bloqueos, ahora))).toEqual(['2027-03-01T13:40:00.000Z']);
    expect(iso(intervalosDePlan(plan, [], new Date('2027-03-01T13:25:00Z')))).toEqual(['2027-03-01T13:40:00.000Z']);
  });
});
