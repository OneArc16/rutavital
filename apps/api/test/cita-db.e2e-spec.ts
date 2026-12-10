import { createSede, createTestApp, createUser, TEST_EPS, TEST_MUNICIPIO, type TestContext } from './support/app.js';

/** Bogotá is UTC-5 all year: 08:00 local = 13:00Z. */
const en = (dia: string, hora: string) => new Date(`${dia}T${hora}:00-05:00`);

describe('appointments tables (citas T1: S2, S4)', () => {
  let ctx: TestContext;
  let sedeA: string;
  let sedeB: string;
  let usuarioId: string;
  let profesionalId: string;
  let otroProfesionalId: string;
  let pacienteId: string;

  async function paciente() {
    return (
      await ctx.prisma.paciente.create({
        data: {
          tipoDoc: 'CC',
          numDoc: `CIT${Date.now()}${Math.floor(Math.random() * 1000)}`,
          primerApellido: 'Pérez',
          primerNombre: 'Ana',
          fechaNacimiento: new Date('1990-01-01T00:00:00Z'),
          sexoBiologico: 'M',
          regimen: 'contributivo',
          epsCodigo: TEST_EPS,
          etnia: 'ninguna',
          discapacidad: 'ninguna',
          municipioDivipola: TEST_MUNICIPIO,
          zona: 'U',
          autorizacionDatosEn: new Date(),
        },
      })
    ).id;
  }

  async function profesional() {
    const u = await createUser(ctx.prisma);
    return (await ctx.prisma.profesional.create({ data: { usuarioId: u.id, registroRethus: `RC${u.id.slice(-10)}`, profesion: 'medicina' } })).id;
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    sedeA = await createSede(ctx.prisma);
    sedeB = await createSede(ctx.prisma);
    usuarioId = (await createUser(ctx.prisma)).id;
    profesionalId = await profesional();
    otroProfesionalId = await profesional();
    pacienteId = await paciente();
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  let minuto = 0;
  /** A fresh slot each time, so tests do not collide on the unique index. */
  const nuevoInicio = () => {
    minuto += 20;
    return new Date(en('2027-03-01', '07:00').getTime() + minuto * 60_000);
  };

  const cita = (sedeId: string, data: { inicio: Date; profesionalId?: string; pacienteId?: string }) =>
    ctx.prisma.withSede(sedeId, (tx) =>
      tx.cita.create({
        data: {
          sedeId,
          pacienteId: data.pacienteId ?? pacienteId,
          profesionalId: data.profesionalId ?? profesionalId,
          inicio: data.inicio,
          fin: new Date(data.inicio.getTime() + 20 * 60_000),
          asignadaPorId: usuarioId,
        },
      }),
    );

  describe('Row Level Security per sede', () => {
    it('only sees the appointments of the active sede and cannot write another sede', async () => {
      const a = await cita(sedeA, { inicio: nuevoInicio() });
      const b = await cita(sedeB, { inicio: nuevoInicio() });
      const visibles = await ctx.prisma.withSede(sedeA, (tx) => tx.cita.findMany({ where: { id: { in: [a.id, b.id] } } }));
      expect(visibles.map((x) => x.id)).toEqual([a.id]);
      await expect(
        ctx.prisma.withSede(sedeA, (tx) =>
          tx.cita.create({
            data: { sedeId: sedeB, pacienteId, profesionalId, inicio: nuevoInicio(), fin: new Date(), asignadaPorId: usuarioId },
          }),
        ),
      ).rejects.toThrow(/row-level security/);
    });
  });

  describe('no double booking', () => {
    it("never holds two active appointments in a professional's slot, even at the same time", async () => {
      const inicio = nuevoInicio();
      const otro = await paciente();
      const resultados = await Promise.allSettled([cita(sedeA, { inicio }), cita(sedeA, { inicio, pacienteId: otro })]);
      expect(resultados.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    });

    it('frees the slot when the appointment is cancelled', async () => {
      const inicio = nuevoInicio();
      const a = await cita(sedeA, { inicio });
      await ctx.prisma.withSede(sedeA, (tx) => tx.cita.update({ where: { id: a.id }, data: { estado: 'cancelada', motivoCancelacion: 'Paciente avisó' } }));
      await expect(cita(sedeA, { inicio, pacienteId: await paciente() })).resolves.toMatchObject({ estado: 'asignada' });
    });

    it('a patient cannot hold two active appointments starting at the same time', async () => {
      const inicio = nuevoInicio();
      await cita(sedeA, { inicio });
      await expect(cita(sedeA, { inicio, profesionalId: otroProfesionalId })).rejects.toThrow();
    });
  });

  describe('states', () => {
    const cambiar = (id: string, data: { estado: 'cumplida' | 'cancelada' | 'no_asistio' | 'asignada'; motivoCancelacion?: string }) =>
      ctx.prisma.withSede(sedeA, (tx) => tx.cita.update({ where: { id }, data }));

    it('a cancellation needs a reason', async () => {
      const a = await cita(sedeA, { inicio: nuevoInicio() });
      await expect(cambiar(a.id, { estado: 'cancelada' })).rejects.toThrow();
    });

    it('final states never change', async () => {
      const a = await cita(sedeA, { inicio: nuevoInicio() });
      await cambiar(a.id, { estado: 'no_asistio' });
      await expect(cambiar(a.id, { estado: 'asignada' })).rejects.toThrow(/is final/);
    });
  });

  describe('professional schedules', () => {
    const horario = (dia: number, desde: string, hasta: string, sedeId = sedeA) =>
      ctx.prisma.horarioProfesional.create({
        data: {
          profesionalId: otroProfesionalId,
          sedeId,
          diaSemana: dia,
          horaInicio: desde,
          horaFin: hasta,
          duracionMinutos: 20,
          vigenteDesde: new Date('2027-01-01T00:00:00Z'),
          creadoPorId: usuarioId,
        },
      });

    it('rejects overlapping schedules of a professional on the same weekday, in any sede', async () => {
      await horario(1, '08:00', '12:00');
      await expect(horario(1, '11:00', '14:00', sedeB)).rejects.toThrow(/horario_superpuesto/);
      await expect(horario(1, '12:00', '14:00')).resolves.toBeDefined();
      await expect(horario(2, '08:00', '12:00')).resolves.toBeDefined();
    });

    it('rejects an end before the start and slot lengths outside 5 to 120 minutes', async () => {
      await expect(horario(3, '12:00', '08:00')).rejects.toThrow();
      await expect(
        ctx.prisma.horarioProfesional.create({
          data: {
            profesionalId: otroProfesionalId,
            sedeId: sedeA,
            diaSemana: 4,
            horaInicio: '08:00',
            horaFin: '12:00',
            duracionMinutos: 3,
            vigenteDesde: new Date('2027-01-01T00:00:00Z'),
            creadoPorId: usuarioId,
          },
        }),
      ).rejects.toThrow();
    });
  });
});
