import { hoyEnBogota } from '@rutavital/shared';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createTestApp, createUser, grantRole, TEST_EPS, TEST_MUNICIPIO, type TestContext } from './support/app.js';

const hoy = hoyEnBogota();
const anio = Number(hoy.slice(0, 4));

describe('settlement at activation (Fase 2 T7c)', () => {
  let ctx: TestContext;
  let http: () => ReturnType<typeof request>;
  let headers: Record<string, string>;
  let profesionalId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    http = () => request(ctx.app.getHttpServer() as App);
    const clerk = await createUser(ctx.prisma);
    const sedeId = await grantRole(ctx.prisma, clerk.id, 'admisionista');
    const { body } = await http().post('/auth/login').send({ usuario: clerk.usuario, password: clerk.password });
    headers = { Authorization: `Bearer ${body.accessToken as string}`, 'x-sede-id': sedeId };
    const medico = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, medico.id, 'medico', sedeId);
    profesionalId = (await ctx.prisma.profesional.create({ data: { usuarioId: medico.id, registroRethus: `LQ${medico.id.slice(-10)}`, profesion: 'medicina' } })).id;

    // Tariff of the current year for contributivo · cotizante · B (no other row is created for this year in tests).
    await ctx.prisma.tarifaModeradora.upsert({
      where: { anio_regimen_tipoAfiliado_rango_concepto: { anio, regimen: 'contributivo', tipoAfiliado: 'cotizante', rango: 'B', concepto: 'cuota_moderadora' } },
      update: { valorPesos: 13800, valorUvb: null },
      create: {
        anio,
        vigenciaDesde: new Date(`${anio}-01-01T00:00:00Z`),
        vigenciaHasta: new Date(`${anio}-12-31T00:00:00Z`),
        regimen: 'contributivo',
        tipoAfiliado: 'cotizante',
        rango: 'B',
        concepto: 'cuota_moderadora',
        valorPesos: 13800,
      },
    });
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  let seq = 0;
  async function activar(
    paciente: { regimen?: 'contributivo' | 'subsidiado'; tipoAfiliado?: 'cotizante' | 'beneficiario' | null; rangoIngreso?: 'A' | 'B' | 'C' | null },
    tipoAtencion = 'consulta_externa',
  ) {
    seq += 1;
    const p = await ctx.prisma.paciente.create({
      data: {
        tipoDoc: 'CC',
        numDoc: `LQ${Date.now().toString().slice(-8)}${seq}`,
        primerApellido: 'Mora',
        primerNombre: 'Elena',
        fechaNacimiento: new Date('1975-04-04T00:00:00Z'),
        sexoBiologico: 'M',
        regimen: paciente.regimen ?? 'contributivo',
        tipoAfiliado: paciente.tipoAfiliado === undefined ? 'cotizante' : paciente.tipoAfiliado,
        rangoIngreso: paciente.rangoIngreso === undefined ? 'B' : paciente.rangoIngreso,
        epsCodigo: TEST_EPS,
        etnia: 'ninguna',
        discapacidad: 'ninguna',
        municipioDivipola: TEST_MUNICIPIO,
        zona: 'U',
        autorizacionDatosEn: new Date(),
      },
    });
    const reg = await http().post('/admisiones').set(headers).send({ pacienteId: p.id });
    const res = await http()
      .post(`/admisiones/${reg.body.id as string}/activar`)
      .set(headers)
      .send({ tipoAtencion, profesionalId, fechaAtencion: hoy });
    return { res, pacienteId: p.id };
  }

  it('charges the cuota of the contributory range and snapshots why', async () => {
    const { res } = await activar({});
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      tipoAfiliado: 'cotizante',
      rangoIngreso: 'B',
      cobroConcepto: 'cuota_moderadora',
      cobroValor: 13800,
      cobroExonerado: false,
      cobroPendiente: false,
      cobroMotivo: 'Contributivo · cotizante · rango B',
    });
  });

  it('keeps the value of the activation day when the tariff changes later', async () => {
    const { res } = await activar({});
    await ctx.prisma.tarifaModeradora.updateMany({
      where: { anio, regimen: 'contributivo', tipoAfiliado: 'cotizante', rango: 'B', concepto: 'cuota_moderadora' },
      data: { valorPesos: 99999 },
    });
    try {
      const despues = await http().get(`/admisiones/${res.body.id as string}`).set(headers);
      expect(despues.body.cobroValor).toBe(13800);
    } finally {
      await ctx.prisma.tarifaModeradora.updateMany({
        where: { anio, regimen: 'contributivo', tipoAfiliado: 'cotizante', rango: 'B', concepto: 'cuota_moderadora' },
        data: { valorPesos: 13800 },
      });
    }
  });

  it('does not charge the PyM route nor the subsidized regime', async () => {
    expect((await activar({}, 'ruta_pym')).res.body).toMatchObject({ cobroValor: 0, cobroExonerado: true });
    expect((await activar({ regimen: 'subsidiado', tipoAfiliado: null, rangoIngreso: null })).res.body).toMatchObject({
      cobroValor: 0,
      cobroExonerado: true,
      cobroMotivo: 'Régimen subsidiado: no se cobra cuota moderadora.',
    });
  });

  it('activates anyway and marks the settlement pending when data or tariff is missing', async () => {
    const sinRango = await activar({ rangoIngreso: null });
    expect(sinRango.res.status).toBe(200);
    expect(sinRango.res.body).toMatchObject({ estado: 'activada', cobroValor: null, cobroPendiente: true });

    const sinTarifa = await activar({ rangoIngreso: 'C' });
    expect(sinTarifa.res.body).toMatchObject({
      cobroPendiente: true,
      cobroMotivo: 'No hay tarifa de cuota moderadora vigente para contributivo · cotizante · rango C.',
    });
  });

  it('applies an exemption in force (decree) without touching the tariffs', async () => {
    const exencion = await ctx.prisma.exencion.create({
      data: {
        tipo: 'decreto',
        motivo: 'Jornada de salud pública',
        norma: 'Decreto de prueba',
        vigenciaDesde: new Date(`${hoy}T00:00:00Z`),
        vigenciaHasta: new Date(`${hoy}T00:00:00Z`),
        regimen: 'contributivo',
        tipoAtencion: 'consulta_externa',
      },
    });
    try {
      const { res } = await activar({});
      expect(res.body).toMatchObject({
        cobroValor: 0,
        cobroExonerado: true,
        exencionId: exencion.id,
        cobroMotivo: 'Exención vigente: Jornada de salud pública (Decreto de prueba).',
      });
    } finally {
      await ctx.prisma.exencion.update({ where: { id: exencion.id }, data: { activo: false } });
    }
  });
});
