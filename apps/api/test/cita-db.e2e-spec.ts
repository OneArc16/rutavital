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

  describe('work schedules (S7)', () => {
    const horario = (sedeId: string, profesional: string | null) =>
      ctx.prisma.horarioLaboral.create({
        data: {
          sedeId,
          profesionalId: profesional,
          nombre: 'Horario laboral',
          creadoPorId: usuarioId,
          bloques: { create: [{ diaSemana: 1, horaInicio: '07:00', horaFin: '12:00' }] },
        },
      });

    it('one active sede-wide schedule per sede, and one particular per professional and sede', async () => {
      const sede = await createSede(ctx.prisma);
      const a = await horario(sede, null);
      await expect(horario(sede, null)).rejects.toThrow();
      await ctx.prisma.horarioLaboral.update({ where: { id: a.id }, data: { activo: false } });
      await expect(horario(sede, null)).resolves.toBeDefined();

      await horario(sede, profesionalId);
      await expect(horario(sede, profesionalId)).rejects.toThrow();
      await expect(horario(await createSede(ctx.prisma), profesionalId)).resolves.toBeDefined();
    });

    it('rejects blocks with an invalid weekday or an end before the start', async () => {
      const h = await horario(await createSede(ctx.prisma), null);
      await expect(ctx.prisma.horarioBloque.create({ data: { horarioId: h.id, diaSemana: 8, horaInicio: '07:00', horaFin: '08:00' } })).rejects.toThrow();
      await expect(ctx.prisma.horarioBloque.create({ data: { horarioId: h.id, diaSemana: 2, horaInicio: '09:00', horaFin: '08:00' } })).rejects.toThrow();
    });
  });

  describe('stored slots (S8, S9)', () => {
    const cupo = (sedeId: string, desde: string, hasta: string, prof = otroProfesionalId) =>
      ctx.prisma.withSede(sedeId, (tx) => tx.cupo.create({ data: { sedeId, profesionalId: prof, inicio: en('2027-04-05', desde), fin: en('2027-04-05', hasta) } }));

    it("never overlaps a professional's active slots, in any sede; generation skips the overlapping ones", async () => {
      await cupo(sedeA, '08:00', '08:20');
      await expect(cupo(sedeB, '08:10', '08:30')).rejects.toThrow(/cupo_profesional_sin_solape/);
      const { count } = await ctx.prisma.withSede(sedeA, (tx) =>
        tx.cupo.createMany({
          data: [
            { sedeId: sedeA, profesionalId: otroProfesionalId, inicio: en('2027-04-05', '08:00'), fin: en('2027-04-05', '08:20') },
            { sedeId: sedeA, profesionalId: otroProfesionalId, inicio: en('2027-04-05', '08:20'), fin: en('2027-04-05', '08:40') },
          ],
          skipDuplicates: true,
        }),
      );
      expect(count).toBe(1);
    });

    it('slots are per sede (RLS)', async () => {
      const c = await cupo(sedeA, '09:00', '09:20');
      expect(await ctx.prisma.withSede(sedeB, (tx) => tx.cupo.count({ where: { id: c.id } }))).toBe(0);
    });

    it('one active appointment per slot', async () => {
      const c = await cupo(sedeA, '10:00', '10:20');
      const crear = async () =>
        ctx.prisma.withSede(sedeA, async (tx) =>
          tx.cita.create({
            data: { sedeId: sedeA, cupoId: c.id, pacienteId: await paciente(), profesionalId: otroProfesionalId, inicio: c.inicio, fin: c.fin, asignadaPorId: usuarioId },
          }),
        );
      await crear();
      await expect(crear()).rejects.toThrow();
    });
  });
});
