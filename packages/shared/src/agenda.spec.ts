import { generarAgendaSchema, MENSAJES_CITA, planificarMedico } from './index.js';

const UUID = '0193a1b2-0000-7000-8000-000000000001';
const horario = [
  { diaSemana: 1, horaInicio: '07:00', horaFin: '12:00' },
  { diaSemana: 1, horaInicio: '13:00', horaFin: '16:30' },
  { diaSemana: 2, horaInicio: '07:00', horaFin: '12:00' },
];
/** 2027-03-01 is a Monday. */
const base = { bloquesHorario: horario, desde: '2027-03-01', hasta: '2027-03-07', duracionGeneral: 30, fechasExcluidas: [] as string[] };

describe('agenda plan per doctor (citas S10)', () => {
  it('takes the work schedule of each weekday and the general slot length', () => {
    expect(planificarMedico({ ...base, medico: {} })).toEqual([
      { fecha: '2027-03-01', bloques: [horario[0], horario[1]].map(({ horaInicio, horaFin }) => ({ horaInicio, horaFin })), duracionMinutos: 30, personalizado: false },
      { fecha: '2027-03-02', bloques: [{ horaInicio: '07:00', horaFin: '12:00' }], duracionMinutos: 30, personalizado: false },
    ]);
  });

  it("applies the doctor's own length, excluded dates (general or the doctor's) and per-date customizations", () => {
    const plan = planificarMedico({
      ...base,
      fechasExcluidas: ['2027-03-02'],
      medico: {
        duracionMinutos: 20,
        dias: [{ fecha: '2027-03-03', bloques: [{ horaInicio: '08:00', horaFin: '10:00' }], duracionMinutos: 15 }],
      },
    });
    expect(plan.map((d) => [d.fecha, d.duracionMinutos, d.personalizado])).toEqual([
      ['2027-03-01', 20, false],
      ['2027-03-03', 15, true],
    ]);
    expect(planificarMedico({ ...base, medico: { fechasExcluidas: ['2027-03-01'] } }).map((d) => d.fecha)).toEqual(['2027-03-02']);
  });
});

describe('generarAgendaSchema (citas S10, S12)', () => {
  const valido = { modalidad: 'presencial', desde: '2027-03-01', hasta: '2027-03-07', duracionMinutos: 30, medicos: [{ profesionalId: UUID }] };

  it('accepts multiples of 5 between 5 and 240 minutes and up to 90 days', () => {
    expect(generarAgendaSchema.safeParse(valido).success).toBe(true);
    expect(generarAgendaSchema.safeParse({ ...valido, duracionMinutos: 240 }).success).toBe(true);
    const mal = generarAgendaSchema.safeParse({ ...valido, duracionMinutos: 32 });
    expect(mal.success).toBe(false);
    expect(mal.error?.issues[0].message).toBe(MENSAJES_CITA.duracion);
    const largo = generarAgendaSchema.safeParse({ ...valido, hasta: '2027-06-01' });
    expect(largo.error?.issues[0].message).toBe(MENSAJES_CITA.generacionLarga);
  });

  it('needs at least one doctor and a known modality', () => {
    expect(generarAgendaSchema.safeParse({ ...valido, medicos: [] }).error?.issues[0].message).toBe(MENSAJES_CITA.sinMedicos);
    expect(generarAgendaSchema.safeParse({ ...valido, modalidad: 'domicilio' }).success).toBe(false);
  });
});
