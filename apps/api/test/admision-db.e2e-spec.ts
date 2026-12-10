import { createSede, createTestApp, createUser, TEST_EPS, TEST_MUNICIPIO, type TestContext } from './support/app.js';

describe('admision table (Fase 2 S1, S5)', () => {
  let ctx: TestContext;
  let sedeA: string;
  let sedeB: string;
  let pacienteId: string;
  let usuarioId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    sedeA = await createSede(ctx.prisma);
    sedeB = await createSede(ctx.prisma);
    usuarioId = (await createUser(ctx.prisma)).id;
    const paciente = await ctx.prisma.paciente.create({
      data: {
        tipoDoc: 'CC',
        numDoc: `ADM${Date.now()}`,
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
    });
    pacienteId = paciente.id;
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const crear = (sedeId: string) =>
    ctx.prisma.withSede(sedeId, (tx) => tx.admision.create({ data: { pacienteId, sedeId, registradaPorId: usuarioId } }));

  describe('Row Level Security per sede', () => {
    it('only sees the admissions of the active sede', async () => {
      const a = await crear(sedeA);
      const b = await crear(sedeB);
      const visibles = await ctx.prisma.withSede(sedeA, (tx) => tx.admision.findMany({ where: { id: { in: [a.id, b.id] } } }));
      expect(visibles.map((x) => x.id)).toEqual([a.id]);
    });

    it('sees nothing without an active sede', async () => {
      await crear(sedeA);
      expect(await ctx.prisma.admision.count()).toBe(0);
    });

    it('cannot create an admission for another sede', async () => {
      await expect(
        ctx.prisma.withSede(sedeA, (tx) => tx.admision.create({ data: { pacienteId, sedeId: sedeB, registradaPorId: usuarioId } })),
      ).rejects.toThrow(/row-level security/);
    });
  });

  describe('one-direction state machine in the database', () => {
    const cambiar = (id: string, estado: 'activada' | 'en_atencion' | 'cerrada' | 'anulada' | 'registrada') =>
      ctx.prisma.withSede(sedeA, (tx) => tx.admision.update({ where: { id }, data: { estado } }));

    it('follows the allowed path to closed', async () => {
      const a = await crear(sedeA);
      await cambiar(a.id, 'activada');
      await cambiar(a.id, 'en_atencion');
      await expect(cambiar(a.id, 'cerrada')).resolves.toMatchObject({ estado: 'cerrada' });
    });

    it('rejects skipping steps and going back', async () => {
      const a = await crear(sedeA);
      await expect(cambiar(a.id, 'en_atencion')).rejects.toThrow(/transition registrada -> en_atencion is not allowed/);
      await cambiar(a.id, 'activada');
      await expect(cambiar(a.id, 'registrada')).rejects.toThrow(/is not allowed/);
    });

    it('freezes final states', async () => {
      const a = await crear(sedeA);
      await cambiar(a.id, 'anulada');
      await expect(
        ctx.prisma.withSede(sedeA, (tx) => tx.admision.update({ where: { id: a.id }, data: { numeroAutorizacion: 'X' } })),
      ).rejects.toThrow(/anulada is final/);
    });

    it('cannot move an admission to another sede or patient', async () => {
      const a = await crear(sedeA);
      await expect(
        ctx.prisma.withSede(sedeA, (tx) => tx.$executeRaw`UPDATE admision SET sede_id = sede_id WHERE id = ${a.id}::uuid`),
      ).resolves.toBe(1);
      await expect(
        ctx.prisma.withSede(sedeA, (tx) => tx.admision.update({ where: { id: a.id }, data: { sedeId: sedeB } })),
      ).rejects.toThrow();
    });
  });

  it('the API role cannot delete admissions', async () => {
    await expect(ctx.prisma.withSede(sedeA, (tx) => tx.$executeRawUnsafe('DELETE FROM admision'))).rejects.toThrow(
      /permission denied/,
    );
  });
});
