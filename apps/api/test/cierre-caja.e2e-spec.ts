import { hoyEnBogota } from '@rutavital/shared';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createTestApp, createUser, grantRole, TEST_EPS, TEST_MUNICIPIO, type TestContext } from './support/app.js';

const hoy = hoyEnBogota();
const anio = Number(hoy.slice(0, 4));

describe('daily cash closing (Fase 2 T7e)', () => {
  let ctx: TestContext;
  let http: () => ReturnType<typeof request>;

  async function login(usuario: string, password: string, sede: string) {
    const { body } = await http().post('/auth/login').send({ usuario, password });
    return { Authorization: `Bearer ${body.accessToken as string}`, 'x-sede-id': sede };
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    http = () => request(ctx.app.getHttpServer() as App);
    await ctx.prisma.tarifaModeradora.upsert({
      where: { anio_regimen_tipoAfiliado_rango_concepto: { anio, regimen: 'contributivo', tipoAfiliado: 'cotizante', rango: 'A', concepto: 'cuota_moderadora' } },
      update: { valorPesos: 5200, valorUvb: null },
      create: {
        anio,
        vigenciaDesde: new Date(`${anio}-01-01T00:00:00Z`),
        vigenciaHasta: new Date(`${anio}-12-31T00:00:00Z`),
        regimen: 'contributivo',
        tipoAfiliado: 'cotizante',
        rango: 'A',
        concepto: 'cuota_moderadora',
        valorPesos: 5200,
      },
    });
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  /** A cashier in a fresh sede with a professional to activate admissions. */
  async function caja() {
    const cajero = await createUser(ctx.prisma);
    const sedeId = await grantRole(ctx.prisma, cajero.id, 'admisionista');
    const headers = await login(cajero.usuario, cajero.password, sedeId);
    const medico = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, medico.id, 'medico', sedeId);
    const profesionalId = (await ctx.prisma.profesional.create({ data: { usuarioId: medico.id, registroRethus: `CJ${medico.id.slice(-10)}`, profesion: 'medicina' } })).id;
    return { sedeId, headers, profesionalId };
  }

  let seq = 0;
  async function cobrar(c: { headers: Record<string, string>; profesionalId: string }, medioPago: string, h = c.headers) {
    seq += 1;
    const p = await ctx.prisma.paciente.create({
      data: {
        tipoDoc: 'CC',
        numDoc: `CJ${Date.now().toString().slice(-8)}${seq}`,
        primerApellido: 'Ríos',
        primerNombre: 'Iván',
        fechaNacimiento: new Date('1982-08-08T00:00:00Z'),
        sexoBiologico: 'H',
        regimen: 'contributivo',
        tipoAfiliado: 'cotizante',
        rangoIngreso: 'A',
        epsCodigo: TEST_EPS,
        etnia: 'ninguna',
        discapacidad: 'ninguna',
        municipioDivipola: TEST_MUNICIPIO,
        zona: 'U',
        autorizacionDatosEn: new Date(),
      },
    });
    const reg = await http().post('/admisiones').set(h).send({ pacienteId: p.id });
    await http()
      .post(`/admisiones/${reg.body.id as string}/activar`)
      .set(h)
      .send({ tipoAtencion: 'consulta_externa', profesionalId: c.profesionalId, fechaAtencion: hoy });
    return http().post(`/admisiones/${reg.body.id as string}/recaudo`).set(h).send({ medioPago });
  }

  it('summarizes the cashier’s day by payment means, with annulled receipts apart', async () => {
    const c = await caja();
    const anular = await cobrar(c, 'efectivo');
    await cobrar(c, 'efectivo');
    await cobrar(c, 'datafono');
    await http().post(`/recaudos/${anular.body.id as string}/anular`).set(c.headers).send({ motivo: 'Cobro repetido' });

    const res = await http().get('/caja/resumen').set(c.headers);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      fecha: hoy,
      porMedio: {
        efectivo: { cantidad: 1, total: 5200 },
        transferencia_qr: { cantidad: 0, total: 0 },
        datafono: { cantidad: 1, total: 5200 },
      },
      anulados: { cantidad: 1, total: 5200 },
      totalEfectivo: 5200,
      totalElectronico: 5200,
      total: 10400,
      cierre: null,
    });
  });

  it('only counts the signed-in cashier’s receipts', async () => {
    const c = await caja();
    const otro = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, otro.id, 'admisionista', c.sedeId);
    await cobrar(c, 'efectivo', await login(otro.usuario, otro.password, c.sedeId));
    const res = await http().get('/caja/resumen').set(c.headers);
    expect(res.body.total).toBe(0);
  });

  it('closes the day with the counted cash and the difference, once, audited', async () => {
    const c = await caja();
    await cobrar(c, 'efectivo');
    await cobrar(c, 'transferencia_qr');

    const res = await http().post('/caja/cierre').set(c.headers).send({ efectivoContado: 5000, observaciones: 'Faltan 200 en monedas' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      fecha: hoy,
      totalEfectivo: 5200,
      totalElectronico: 5200,
      cantidadRecibos: 2,
      cantidadAnulados: 0,
      efectivoContado: 5000,
      diferencia: -200,
      observaciones: 'Faltan 200 en monedas',
    });
    expect(await ctx.prisma.auditoria.count({ where: { entidad: 'cierre_caja', entidadId: res.body.id } })).toBe(1);

    const again = await http().post('/caja/cierre').set(c.headers).send({ efectivoContado: 5200 });
    expect(again.status).toBe(409);
    expect(again.body.message).toBe('Su caja de este día ya está cerrada.');
    expect((await http().get('/caja/resumen').set(c.headers)).body.cierre).toMatchObject({ id: res.body.id, diferencia: -200 });
  });

  it('after closing, the cashier cannot collect or annul receipts of that day; others can collect', async () => {
    const c = await caja();
    const { body: recibo } = await cobrar(c, 'efectivo');
    await http().post('/caja/cierre').set(c.headers).send({ efectivoContado: 5200 });

    const nuevo = await cobrar(c, 'efectivo');
    expect(nuevo.status).toBe(409);
    expect(nuevo.body.message).toBe('Su caja de este día ya está cerrada.');
    const anulacion = await http().post(`/recaudos/${recibo.id as string}/anular`).set(c.headers).send({ motivo: 'Intento posterior' });
    expect(anulacion.status).toBe(409);
    expect(anulacion.body.message).toBe('El recibo pertenece a una caja ya cerrada.');

    const otro = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, otro.id, 'admisionista', c.sedeId);
    expect((await cobrar(c, 'efectivo', await login(otro.usuario, otro.password, c.sedeId))).status).toBe(201);
  });

  it('closes an empty day with zeros', async () => {
    const c = await caja();
    const res = await http().post('/caja/cierre').set(c.headers).send({ efectivoContado: 0 });
    expect(res.body).toMatchObject({ totalEfectivo: 0, totalElectronico: 0, cantidadRecibos: 0, diferencia: 0 });
  });

  it('lists the sede closings of a day and keeps them immutable', async () => {
    const c = await caja();
    const { body: cierre } = await http().post('/caja/cierre').set(c.headers).send({ efectivoContado: 0 });
    const lista = await http().get('/caja/cierres').query({ fecha: hoy }).set(c.headers);
    expect(lista.body.map((x: { id: string }) => x.id)).toContain(cierre.id);
    await expect(
      ctx.prisma.withSede(c.sedeId, (tx) => tx.$executeRawUnsafe(`UPDATE cierre_caja SET diferencia = 0 WHERE id = '${cierre.id as string}'`)),
    ).rejects.toThrow(/permission denied/);
  });
});
