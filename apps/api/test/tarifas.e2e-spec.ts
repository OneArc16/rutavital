import request from 'supertest';
import type { App } from 'supertest/types.js';
import { adminSession, createTestApp, createUser, grantRole, type TestContext } from './support/app.js';

/** Far-future years keep this file independent from real vigencias. */
const ANIO = 2091;

describe('fees: UVB, cuota moderadora tariffs and next vigencia (Fase 2 T7b)', () => {
  let ctx: TestContext;
  let http: () => ReturnType<typeof request>;
  let headers: Record<string, string>;

  beforeAll(async () => {
    ctx = await createTestApp();
    http = () => request(ctx.app.getHttpServer() as App);
    ({ headers } = await adminSession(ctx));
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const tarifa = (extra: object = {}) => ({
    anio: ANIO,
    regimen: 'contributivo',
    tipoAfiliado: 'cotizante',
    rango: 'A',
    concepto: 'cuota_moderadora',
    valorUvb: 0.3,
    ...extra,
  });

  it('stores the UVB of a year with its norm', async () => {
    const res = await http().put(`/tarifas/uvb/${ANIO}`).set(headers).send({ valor: 11552, norma: 'Res. DIAN 000238 de 2090' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ anio: ANIO, valor: 11552, norma: 'Res. DIAN 000238 de 2090' });
    expect(await ctx.prisma.auditoria.count({ where: { entidad: 'uvb', entidadId: String(ANIO) } })).toBe(1);
  });

  it('creates a tariff and computes its value in pesos from UVB, rounded to the nearest hundred', async () => {
    await http().put(`/tarifas/uvb/${ANIO}`).set(headers).send({ valor: 11552, norma: 'Res. X' });
    const res = await http().post('/tarifas').set(headers).send(tarifa());

    expect(res.status).toBe(201);
    // 0.3 × 11 552 = 3 465.6 → 3 500
    expect(res.body).toMatchObject({
      anio: ANIO,
      vigenciaDesde: `${ANIO}-01-01`,
      vigenciaHasta: `${ANIO}-12-31`,
      valorUvb: 0.3,
      valorPesos: null,
      valorCalculado: 3500,
    });
  });

  it('uses the value in pesos when the Ministry publishes it in pesos', async () => {
    const res = await http()
      .post('/tarifas')
      .set(headers)
      .send(tarifa({ rango: 'B', valorUvb: null, valorPesos: 13800 }));
    expect(res.body.valorCalculado).toBe(13800);
  });

  it('requires a value and refuses duplicates of the same row', async () => {
    expect((await http().post('/tarifas').set(headers).send(tarifa({ rango: 'C', valorUvb: null }))).status).toBe(400);
    await http().post('/tarifas').set(headers).send(tarifa({ tipoAfiliado: 'beneficiario' }));
    const dup = await http().post('/tarifas').set(headers).send(tarifa({ tipoAfiliado: 'beneficiario' }));
    expect(dup.status).toBe(409);
    expect(dup.body.message).toBe('Ya existe una tarifa para ese año, régimen, tipo de afiliado, rango y concepto.');
  });

  it('a UVB value missing for the year leaves the computed value empty', async () => {
    const res = await http()
      .post('/tarifas')
      .set(headers)
      .send(tarifa({ anio: ANIO + 5 }));
    expect(res.status).toBe(201);
    expect(res.body.valorCalculado).toBeNull();
  });

  it('lists the tariffs of a year and edits one, auditing the change', async () => {
    const { body } = await http().post('/tarifas').set(headers).send(tarifa({ anio: ANIO + 1, rango: 'C' }));
    const res = await http().patch(`/tarifas/${body.id as string}`).set(headers).send({ valorUvb: 0.5, topeAnual: 200000 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ valorUvb: 0.5, topeAnual: 200000 });

    const lista = await http().get('/tarifas').query({ anio: ANIO + 1 }).set(headers);
    expect(lista.body.map((t: { id: string }) => t.id)).toContain(body.id);
    const audit = await ctx.prisma.auditoria.findFirstOrThrow({ where: { entidad: 'tarifa_moderadora', entidadId: body.id, accion: 'editar' } });
    expect(audit.antes).toMatchObject({ valorUvb: 0.3 });
  });

  it('copies a year into the next one, scheduled from 1 January', async () => {
    const origen = ANIO + 2;
    await http().post('/tarifas').set(headers).send(tarifa({ anio: origen }));
    await http().post('/tarifas').set(headers).send(tarifa({ anio: origen, rango: 'B' }));

    const res = await http().post(`/tarifas/vigencias/${origen}/siguiente`).set(headers);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ anio: origen + 1, copiadas: 2 });

    const nuevas = await http().get('/tarifas').query({ anio: origen + 1 }).set(headers);
    expect(nuevas.body).toHaveLength(2);
    expect(nuevas.body[0]).toMatchObject({ vigenciaDesde: `${origen + 1}-01-01`, vigenciaHasta: `${origen + 1}-12-31` });

    const otraVez = await http().post(`/tarifas/vigencias/${origen}/siguiente`).set(headers);
    expect(otraVez.status).toBe(409);
    expect(otraVez.body.message).toBe(`La vigencia ${origen + 1} ya tiene tarifas.`);
  });

  it('warns from 1 December when next year is not loaded', async () => {
    const res = await http().get('/tarifas/estado').query({ hoy: `${ANIO + 10}-12-01` }).set(headers);
    expect(res.body).toEqual({ anioSiguiente: ANIO + 11, cargado: false, aviso: `Cargue las tarifas de ${ANIO + 11} antes del 1 de enero.` });

    const noviembre = await http().get('/tarifas/estado').query({ hoy: `${ANIO + 10}-11-30` }).set(headers);
    expect(noviembre.body.aviso).toBeNull();

    const cargado = await http().get('/tarifas/estado').query({ hoy: `${ANIO}-12-15` }).set(headers);
    expect(cargado.body).toMatchObject({ anioSiguiente: ANIO + 1, cargado: true, aviso: null });
  });

  it('requires tarifas.editar', async () => {
    const clerk = await createUser(ctx.prisma);
    const sede = await grantRole(ctx.prisma, clerk.id, 'admisionista');
    const { body } = await http().post('/auth/login').send({ usuario: clerk.usuario, password: clerk.password });
    const res = await http()
      .post('/tarifas')
      .set({ Authorization: `Bearer ${body.accessToken as string}`, 'x-sede-id': sede })
      .send(tarifa());
    expect(res.status).toBe(403);
  });
});
