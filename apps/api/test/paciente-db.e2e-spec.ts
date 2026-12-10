import { createTestApp, TEST_EPS, TEST_MUNICIPIO, type TestContext } from './support/app.js';

describe('paciente table (S7)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const base = (numDoc: string) => ({
    tipoDoc: 'CC',
    numDoc,
    primerApellido: 'Pérez',
    primerNombre: 'Ana',
    fechaNacimiento: new Date('1990-05-10T00:00:00Z'),
    sexoBiologico: 'M' as const,
    regimen: 'contributivo' as const,
    epsCodigo: TEST_EPS,
    etnia: 'ninguna' as const,
    discapacidad: 'ninguna' as const,
    municipioDivipola: TEST_MUNICIPIO,
    zona: 'U' as const,
    autorizacionDatosEn: new Date(),
  });

  it('allows one patient per document type and number', async () => {
    await ctx.prisma.paciente.create({ data: base('900100') });
    await expect(ctx.prisma.paciente.create({ data: base('900100') })).rejects.toThrow(/Unique constraint/);
    await expect(ctx.prisma.paciente.create({ data: { ...base('900100'), tipoDoc: 'TI' } })).resolves.toBeDefined();
  });

  it('only accepts municipalities, document types and EPS from the official catalogs', async () => {
    await expect(ctx.prisma.paciente.create({ data: { ...base('900101'), municipioDivipola: '00000' } })).rejects.toThrow(
      /Foreign key/,
    );
    await expect(ctx.prisma.paciente.create({ data: { ...base('900102'), tipoDoc: 'ZZ' } })).rejects.toThrow(/Foreign key/);
    await expect(ctx.prisma.paciente.create({ data: { ...base('900103'), epsCodigo: 'NOEXISTE' } })).rejects.toThrow(
      /Foreign key/,
    );
  });

  it('the API role cannot delete patients or companions', async () => {
    await expect(ctx.prisma.$executeRawUnsafe('DELETE FROM paciente')).rejects.toThrow(/permission denied/);
    await expect(ctx.prisma.$executeRawUnsafe('DELETE FROM acompanante')).rejects.toThrow(/permission denied/);
  });
});
