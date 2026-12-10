import { hoyEnBogota } from '@rutavital/shared';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createTestApp, createUser, grantRole, TEST_EPS, TEST_MUNICIPIO, type TestContext } from './support/app.js';

const hoy = hoyEnBogota();
const anio = Number(hoy.slice(0, 4));

describe('cash collection and receipts (Fase 2 T7d)', () => {
  let ctx: TestContext;
  let http: () => ReturnType<typeof request>;
  let headers: Record<string, string>;
  let sedeId: string;
  let profesionalId: string;

  async function login(usuario: string, password: string, sede: string) {
    const { body } = await http().post('/auth/login').send({ usuario, password });
    return { Authorization: `Bearer ${body.accessToken as string}`, 'x-sede-id': sede };
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    http = () => request(ctx.app.getHttpServer() as App);
    const clerk = await createUser(ctx.prisma);
    sedeId = await grantRole(ctx.prisma, clerk.id, 'admisionista');
    headers = await login(clerk.usuario, clerk.password, sedeId);
    const medico = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, medico.id, 'medico', sedeId);
    profesionalId = (await ctx.prisma.profesional.create({ data: { usuarioId: medico.id, registroRethus: `RC${medico.id.slice(-10)}`, profesion: 'medicina' } })).id;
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

  let seq = 0;
  async function admisionActiva(opts: { tipoAtencion?: string; rangoIngreso?: 'A' | null } = {}) {
    seq += 1;
    const p = await ctx.prisma.paciente.create({
      data: {
        tipoDoc: 'CC',
        numDoc: `RC${Date.now().toString().slice(-8)}${seq}`,
        primerApellido: 'Vélez',
        primerNombre: 'Tomás',
        fechaNacimiento: new Date('1970-07-07T00:00:00Z'),
        sexoBiologico: 'H',
        regimen: 'contributivo',
        tipoAfiliado: 'cotizante',
        rangoIngreso: opts.rangoIngreso === undefined ? 'A' : opts.rangoIngreso,
        epsCodigo: TEST_EPS,
        etnia: 'ninguna',
        discapacidad: 'ninguna',
        municipioDivipola: TEST_MUNICIPIO,
        zona: 'U',
        autorizacionDatosEn: new Date(),
      },
    });
    const reg = await http().post('/admisiones').set(headers).send({ pacienteId: p.id });
    await http()
      .post(`/admisiones/${reg.body.id as string}/activar`)
      .set(headers)
      .send({ tipoAtencion: opts.tipoAtencion ?? 'consulta_externa', profesionalId, fechaAtencion: hoy });
    return reg.body.id as string;
  }

  const pagar = (admisionId: string, medioPago = 'efectivo', h = headers) =>
    http().post(`/admisiones/${admisionId}/recaudo`).set(h).send({ medioPago });

  it('collects the settled cuota and issues receipt 1 of the sede, audited', async () => {
    const id = await admisionActiva();
    const res = await pagar(id);

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      admisionId: id,
      numeroRecibo: 1,
      recibo: 'RC-000001',
      concepto: 'cuota_moderadora',
      valor: 5200,
      medioPago: 'efectivo',
      estado: 'vigente',
    });
    expect(await ctx.prisma.auditoria.count({ where: { entidad: 'recaudo', entidadId: res.body.id, accion: 'crear' } })).toBe(1);
  });

  it('numbers receipts consecutively per sede, also under concurrency', async () => {
    const ids = await Promise.all([admisionActiva(), admisionActiva(), admisionActiva(), admisionActiva()]);
    const recibos = await Promise.all(ids.map((id, i) => pagar(id, i % 2 ? 'datafono' : 'transferencia_qr')));
    const numeros = recibos.map((r) => r.body.numeroRecibo as number).sort((a, b) => a - b);
    expect(recibos.every((r) => r.status === 201)).toBe(true);
    expect(numeros).toEqual([numeros[0], numeros[0] + 1, numeros[0] + 2, numeros[0] + 3]);
  });

  it('keeps one valid receipt per admission', async () => {
    const id = await admisionActiva();
    await pagar(id);
    const dup = await pagar(id);
    expect(dup.status).toBe(409);
    expect(dup.body.message).toBe('La admisión ya tiene un recibo vigente.');
  });

  it('refuses to collect when nothing is owed or the settlement is pending', async () => {
    const pym = await pagar(await admisionActiva({ tipoAtencion: 'ruta_pym' }));
    expect(pym.status).toBe(409);
    expect(pym.body.message).toBe('La admisión no tiene valor por cobrar.');

    const pendiente = await pagar(await admisionActiva({ rangoIngreso: null }));
    expect(pendiente.status).toBe(409);
    expect(pendiente.body.message).toBe('La liquidación está pendiente: Falta el tipo de afiliado o el rango de ingreso del paciente.');
  });

  it('annuls a receipt with a reason, never reusing its number', async () => {
    const id = await admisionActiva();
    const { body: recibo } = await pagar(id);

    expect((await http().post(`/recaudos/${recibo.id as string}/anular`).set(headers).send({})).status).toBe(400);
    const anulado = await http().post(`/recaudos/${recibo.id as string}/anular`).set(headers).send({ motivo: 'Valor digitado en otra caja' });
    expect(anulado.status).toBe(200);
    expect(anulado.body).toMatchObject({ estado: 'anulado', motivoAnulacion: 'Valor digitado en otra caja' });
    expect((await http().post(`/recaudos/${recibo.id as string}/anular`).set(headers).send({ motivo: 'Otra vez' })).status).toBe(409);

    const nuevo = await pagar(id);
    expect(nuevo.status).toBe(201);
    expect(nuevo.body.numeroRecibo).toBeGreaterThan(recibo.numeroRecibo);
  });

  it('shows the receipt with the data to print it', async () => {
    const id = await admisionActiva();
    const { body: recibo } = await pagar(id, 'datafono');
    const res = await http().get(`/recaudos/${recibo.id as string}`).set(headers);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      recibo: recibo.recibo,
      valor: 5200,
      medioPago: 'datafono',
      paciente: { primerNombre: 'Tomás', primerApellido: 'Vélez' },
      sede: { id: sedeId },
      cajero: { nombre: 'Test User' },
    });
  });

  it('receipts are fixed in the database: only the annulment columns can change', async () => {
    const { body: recibo } = await pagar(await admisionActiva());
    const rls = (sql: string) => ctx.prisma.withSede(sedeId, (tx) => tx.$executeRawUnsafe(sql));
    await expect(rls(`UPDATE recaudo SET valor = 1 WHERE id = '${recibo.id as string}'`)).rejects.toThrow(/permission denied/);
    await expect(rls(`DELETE FROM recaudo WHERE id = '${recibo.id as string}'`)).rejects.toThrow(/permission denied/);
    await rls(`UPDATE recaudo SET estado = 'anulado', motivo_anulacion = 'x' WHERE id = '${recibo.id as string}'`);
    await expect(rls(`UPDATE recaudo SET estado = 'vigente' WHERE id = '${recibo.id as string}'`)).rejects.toThrow(/cannot go back/);
  });

  it('another sede cannot see receipts, and collecting needs caja.recaudar', async () => {
    const { body: recibo } = await pagar(await admisionActiva());
    const otro = await createUser(ctx.prisma);
    const otraSede = await grantRole(ctx.prisma, otro.id, 'admisionista');
    expect((await http().get(`/recaudos/${recibo.id as string}`).set(await login(otro.usuario, otro.password, otraSede))).status).toBe(404);

    const auditor = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, auditor.id, 'auditor_medico', sedeId);
    expect((await pagar(await admisionActiva(), 'efectivo', await login(auditor.usuario, auditor.password, sedeId))).status).toBe(403);
  });

  describe('cash desk lists for the screen (T9)', () => {
    type Pendiente = { admisionId: string; cobroValor: number | null; cobroPendiente: boolean; cobroMotivo: string; paciente: { primerNombre: string } };
    const pendientes = async () => (await http().get('/caja/pendientes').set(headers)).body as Pendiente[];

    it("lists today's admissions with something to collect until they are paid", async () => {
      const id = await admisionActiva();
      const sinRango = await admisionActiva({ rangoIngreso: null });
      const antes = await pendientes();
      expect(antes.find((p) => p.admisionId === id)).toMatchObject({
        cobroValor: 5200,
        cobroPendiente: false,
        paciente: { primerNombre: 'Tomás' },
      });
      expect(antes.find((p) => p.admisionId === sinRango)).toMatchObject({ cobroPendiente: true });

      await pagar(id, 'datafono');
      expect((await pendientes()).some((p) => p.admisionId === id)).toBe(false);
    });

    it("lists the cashier's receipts of the day, annulled ones included", async () => {
      const id = await admisionActiva();
      const { body: recibo } = await pagar(id, 'transferencia_qr');
      await http().post(`/recaudos/${recibo.id as string}/anular`).set(headers).send({ motivo: 'Cobro duplicado' });

      const res = await http().get('/caja/recibos').set(headers);
      expect(res.status).toBe(200);
      expect(res.body.find((r: { id: string }) => r.id === recibo.id)).toMatchObject({
        recibo: recibo.recibo,
        valor: 5200,
        medioPago: 'transferencia_qr',
        estado: 'anulado',
        admisionId: id,
        paciente: { primerNombre: 'Tomás', primerApellido: 'Vélez' },
      });

      const otro = await createUser(ctx.prisma);
      await grantRole(ctx.prisma, otro.id, 'admisionista', sedeId);
      const ajenos = await http().get('/caja/recibos').set(await login(otro.usuario, otro.password, sedeId));
      expect(ajenos.body).toEqual([]);
    });
  });

  describe('manual exoneration (justified and audited)', () => {
    const exonerar = (id: string, body: object) => http().post(`/admisiones/${id}/exonerar`).set(headers).send(body);

    it('exonerates with a justification, recording the previous value', async () => {
      const id = await admisionActiva();
      expect((await exonerar(id, { justificacion: 'corta' })).status).toBe(400);

      const res = await exonerar(id, { justificacion: 'Paciente víctima del conflicto armado, soporte RUV' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        cobroValor: 0,
        cobroExonerado: true,
        cobroPendiente: false,
        cobroMotivo: 'Exoneración manual: Paciente víctima del conflicto armado, soporte RUV',
      });
      const audit = await ctx.prisma.auditoria.findFirstOrThrow({
        where: { entidad: 'admision', entidadId: id, detalle: { path: ['exoneracionManual'], equals: true } },
      });
      expect(audit.antes).toMatchObject({ cobroValor: 5200, cobroExonerado: false });
      expect((await pagar(id)).status).toBe(409);
    });

    it('also resolves a pending settlement', async () => {
      const id = await admisionActiva({ rangoIngreso: null });
      const res = await exonerar(id, { justificacion: 'Sin soporte de rango, autorizado por coordinación' });
      expect(res.body).toMatchObject({ cobroExonerado: true, cobroPendiente: false });
    });

    it('requires annulling a valid receipt first', async () => {
      const id = await admisionActiva();
      const { body: recibo } = await pagar(id);
      const conRecibo = await exonerar(id, { justificacion: 'Exoneración posterior al pago' });
      expect(conRecibo.status).toBe(409);
      expect(conRecibo.body.message).toBe('Anule el recibo vigente antes de exonerar.');

      await http().post(`/recaudos/${recibo.id as string}/anular`).set(headers).send({ motivo: 'Se exonera la atención' });
      expect((await exonerar(id, { justificacion: 'Exoneración posterior al pago' })).status).toBe(200);
    });

    it('refuses an admission that is already exonerated', async () => {
      const res = await exonerar(await admisionActiva({ tipoAtencion: 'ruta_pym' }), { justificacion: 'Intento redundante de exonerar' });
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('La admisión ya está exonerada.');
    });
  });
});
