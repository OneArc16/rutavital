import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createTestApp, createUser, grantRole, TEST_EPS, TEST_MUNICIPIO, type TestContext } from './support/app.js';

describe('catalog lookup for forms (T9)', () => {
  let ctx: TestContext;
  let http: () => ReturnType<typeof request>;
  let headers: Record<string, string>;

  beforeAll(async () => {
    ctx = await createTestApp();
    http = () => request(ctx.app.getHttpServer() as App);
    const user = await createUser(ctx.prisma);
    const sedeId = await grantRole(ctx.prisma, user.id, 'admisionista');
    const { body } = await http().post('/auth/login').send({ usuario: user.usuario, password: user.password });
    headers = { Authorization: `Bearer ${body.accessToken as string}`, 'x-sede-id': sedeId };
    const vigenteDesde = new Date('2026-01-01T00:00:00Z');
    await ctx.prisma.catalogoEps.createMany({
      data: [
        { codigo: 'EPSX99', nombre: 'EPS retirada', vigenteDesde, activo: false },
        { codigo: 'EPSC01', nombre: 'EPS UNO', regimenes: 'EPS REGIMEN CONTRIBUTIVO', vigenteDesde },
        { codigo: 'EPSS01', nombre: 'EPS UNO', regimenes: 'EPS REGIMEN SUBSIDIADO MOVILIDAD', vigenteDesde },
        { codigo: 'EASC01', nombre: 'ENTIDAD ADAPTADA', regimenes: 'ENTIDAD ADAPTADA', vigenteDesde },
        { codigo: 'RESC01', nombre: 'MAGISTERIO', regimenes: 'REGIMEN ESPECIAL Y DE EXCEPCION', vigenteDesde },
      ],
      skipDuplicates: true,
    });
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('lists document types and EPS in force, by name', async () => {
    const tipos = await http().get('/catalogos/tipo-documento').set(headers);
    expect(tipos.status).toBe(200);
    expect(tipos.body).toEqual(
      expect.arrayContaining([
        { codigo: 'CC', nombre: 'Cédula de ciudadanía' },
        { codigo: 'TI', nombre: 'Tarjeta de identidad' },
      ]),
    );

    const eps = await http().get('/catalogos/eps').set(headers);
    expect(eps.body).toContainEqual({ codigo: TEST_EPS, nombre: 'EPS de pruebas' });
    expect(eps.body.some((e: { codigo: string }) => e.codigo === 'EPSX99')).toBe(false);
  });

  it("filters EPS by the patient's regime, keeping those without a classification", async () => {
    const codigos = async (regimen: string) =>
      ((await http().get(`/catalogos/eps?regimen=${regimen}`).set(headers)).body as { codigo: string }[]).map((e) => e.codigo);

    const contributivo = await codigos('contributivo');
    expect(contributivo).toEqual(expect.arrayContaining(['EPSC01', 'EASC01', TEST_EPS]));
    expect(contributivo).not.toContain('EPSS01');
    expect(contributivo).not.toContain('RESC01');

    const subsidiado = await codigos('subsidiado');
    expect(subsidiado).toContain('EPSS01');
    expect(subsidiado).not.toContain('EPSC01');

    expect(await codigos('especial')).toContain('RESC01');
    expect(await codigos('excepcion')).toContain('RESC01');
    expect(await codigos('no_asegurado')).toEqual([]);
    expect((await http().get('/catalogos/eps?regimen=otro').set(headers)).status).toBe(400);
  });

  it('searches municipalities by name or code, with their department', async () => {
    const porNombre = await http().get('/catalogos/divipola?q=letic').set(headers);
    expect(porNombre.body).toContainEqual({ codigo: TEST_MUNICIPIO, nombre: 'Leticia', departamentoNombre: 'Amazonas' });
    const porCodigo = await http().get('/catalogos/divipola?q=9100').set(headers);
    expect(porCodigo.body.map((m: { codigo: string }) => m.codigo)).toContain(TEST_MUNICIPIO);
  });

  it('rejects unknown catalogs and requires a session', async () => {
    expect((await http().get('/catalogos/cie10').set(headers)).status).toBe(404);
    expect((await http().get('/catalogos/eps')).status).toBe(401);
  });
});
