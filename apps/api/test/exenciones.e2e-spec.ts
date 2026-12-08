import request from 'supertest';
import type { App } from 'supertest/types.js';
import { adminSession, createTestApp, type TestContext } from './support/app.js';

/** Far-future dates: these exemptions never apply to other test files. */
const exencion = (extra: object = {}) => ({
  tipo: 'decreto',
  motivo: 'Emergencia sanitaria',
  norma: 'Decreto 999 de 2095',
  vigenciaDesde: '2095-03-01',
  vigenciaHasta: '2095-06-30',
  ...extra,
});

describe('exemptions (Fase 2 T7c)', () => {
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

  it('registers an exemption with its norm, reason, validity and optional scope', async () => {
    const res = await http()
      .post('/exenciones')
      .set(headers)
      .send(exencion({ regimen: 'contributivo', tipoAtencion: 'consulta_externa' }));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      tipo: 'decreto',
      motivo: 'Emergencia sanitaria',
      norma: 'Decreto 999 de 2095',
      vigenciaDesde: '2095-03-01',
      vigenciaHasta: '2095-06-30',
      regimen: 'contributivo',
      tipoAtencion: 'consulta_externa',
      activo: true,
    });
    expect(await ctx.prisma.auditoria.count({ where: { entidad: 'exencion', entidadId: res.body.id } })).toBe(1);
  });

  it('applies to every regime and attention type when no scope is given', async () => {
    const res = await http().post('/exenciones').set(headers).send(exencion());
    expect(res.body).toMatchObject({ regimen: null, tipoAtencion: null });
  });

  it('validates dates and fields', async () => {
    expect((await http().post('/exenciones').set(headers).send(exencion({ vigenciaHasta: '2095-01-01' }))).status).toBe(400);
    expect((await http().post('/exenciones').set(headers).send(exencion({ norma: '' }))).status).toBe(400);
    expect((await http().post('/exenciones').set(headers).send(exencion({ tipo: 'regalo' }))).status).toBe(400);
  });

  it('lists and deactivates exemptions without deleting them', async () => {
    const { body } = await http().post('/exenciones').set(headers).send(exencion({ motivo: 'Programa especial' }));
    const res = await http().patch(`/exenciones/${body.id as string}`).set(headers).send({ activo: false });
    expect(res.status).toBe(200);
    expect(res.body.activo).toBe(false);
    const lista = await http().get('/exenciones').set(headers);
    expect(lista.body.find((e: { id: string }) => e.id === body.id)).toMatchObject({ activo: false });
  });
});
