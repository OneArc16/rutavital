import { hoyEnBogota } from '@rutavital/shared';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { adminSession, createSede, createTestApp, createUser, grantRole, TEST_EPS, TEST_MUNICIPIO, type TestContext } from './support/app.js';

const anio = Number(hoyEnBogota().slice(0, 4));
const VIGENTE = { fechaInicio: `${anio}-01-01`, fechaFin: `${anio + 1}-12-31` };

describe('EPS contracts and their choice at activation (Fase 2 T7a, S4)', () => {
  let ctx: TestContext;
  let http: () => ReturnType<typeof request>;

  beforeAll(async () => {
    ctx = await createTestApp();
    http = () => request(ctx.app.getHttpServer() as App);
    await ctx.prisma.catalogoCups.createMany({
      data: [
        { codigo: '890201', nombre: 'Consulta de primera vez por medicina general', vigenteDesde: new Date('2026-01-01') },
        { codigo: '890205', nombre: 'Consulta de primera vez por enfermería', vigenteDesde: new Date('2026-01-01') },
      ],
      skipDuplicates: true,
    });
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  let seq = 0;
  /** An administrator and an admissions clerk sharing a fresh sede, plus a professional there. */
  async function escenario() {
    const { headers: admin, sedeId } = await adminSession(ctx);
    const clerk = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, clerk.id, 'admisionista', sedeId);
    const { body } = await http().post('/auth/login').send({ usuario: clerk.usuario, password: clerk.password });
    const admisiones = { Authorization: `Bearer ${body.accessToken as string}`, 'x-sede-id': sedeId };
    const medico = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, medico.id, 'medico', sedeId);
    const profesionalId = (
      await ctx.prisma.profesional.create({ data: { usuarioId: medico.id, registroRethus: `CT${medico.id.slice(-10)}`, profesion: 'medicina' } })
    ).id;
    return { admin, admisiones, sedeId, profesionalId };
  }

  const contrato = (sedeId: string, extra: object = {}) => {
    seq += 1;
    return {
      epsCodigo: TEST_EPS,
      numero: `C-${Date.now()}-${seq}`,
      cucon: `CUCON${Date.now().toString().slice(-6)}${seq}`,
      modalidad: 'capita',
      regimen: 'contributivo',
      ...VIGENTE,
      valorMensual: 12_500_000,
      sedes: [sedeId],
      servicios: ['890201'],
      ...extra,
    };
  };

  async function admisionRegistrada(admisiones: Record<string, string>) {
    seq += 1;
    const p = await ctx.prisma.paciente.create({
      data: {
        tipoDoc: 'CC',
        numDoc: `CT${Date.now().toString().slice(-8)}${seq}`,
        primerApellido: 'Díaz',
        primerNombre: 'Rosa',
        fechaNacimiento: new Date('1980-02-02T00:00:00Z'),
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
    const { body } = await http().post('/admisiones').set(admisiones).send({ pacienteId: p.id });
    return body.id as string;
  }

  describe('administration', () => {
    it('registers a contract with sedes and covered CUPS, and audits it', async () => {
      const { admin, sedeId } = await escenario();
      const data = contrato(sedeId);
      const res = await http().post('/contratos').set(admin).send(data);

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        numero: data.numero,
        cucon: data.cucon,
        modalidad: 'capita',
        regimen: 'contributivo',
        fechaInicio: VIGENTE.fechaInicio,
        fechaFin: VIGENTE.fechaFin,
        valorMensual: 12_500_000,
        activo: true,
        sedes: [sedeId],
        servicios: ['890201'],
      });
      expect(await ctx.prisma.auditoria.count({ where: { entidad: 'contrato', entidadId: res.body.id, accion: 'crear' } })).toBe(1);
    });

    it('validates dates, EPS, CUPS, duplicates and the sedes the administrator manages', async () => {
      const { admin, sedeId } = await escenario();
      expect((await http().post('/contratos').set(admin).send(contrato(sedeId, { fechaFin: `${anio - 1}-01-01` }))).status).toBe(400);
      expect((await http().post('/contratos').set(admin).send(contrato(sedeId, { epsCodigo: 'NOEXISTE' }))).body.message).toContain(
        'La EPS no existe o no está vigente.',
      );
      expect((await http().post('/contratos').set(admin).send(contrato(sedeId, { servicios: ['999999'] }))).body.message).toContain(
        'CUPS desconocido: 999999.',
      );
      const data = contrato(sedeId);
      await http().post('/contratos').set(admin).send(data);
      expect((await http().post('/contratos').set(admin).send({ ...contrato(sedeId), numero: data.numero })).status).toBe(409);
      const ajena = await createSede(ctx.prisma);
      expect((await http().post('/contratos').set(admin).send(contrato(ajena))).status).toBe(403);
    });

    it('lists and updates contracts (vigencia, active flag, sedes, services)', async () => {
      const { admin, sedeId } = await escenario();
      const { body } = await http().post('/contratos').set(admin).send(contrato(sedeId));

      const res = await http()
        .patch(`/contratos/${body.id as string}`)
        .set(admin)
        .send({ fechaFin: `${anio}-06-30`, activo: false, servicios: ['890201', '890205'] });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ fechaFin: `${anio}-06-30`, activo: false, servicios: ['890201', '890205'] });

      const lista = await http().get('/contratos').set(admin);
      expect(lista.body.find((c: { id: string }) => c.id === body.id)).toMatchObject({ activo: false });
    });
  });

  describe('choice at activation', () => {
    const activar = (admisiones: Record<string, string>, id: string, profesionalId: string, extra: object = {}) =>
      http()
        .post(`/admisiones/${id}/activar`)
        .set(admisiones)
        .send({ tipoAtencion: 'consulta_externa', profesionalId, fechaAtencion: hoyEnBogota(), ...extra });

    it('takes the only contract in force and snapshots it with its CUCON', async () => {
      const { admin, admisiones, sedeId, profesionalId } = await escenario();
      const { body: c } = await http().post('/contratos').set(admin).send(contrato(sedeId, { modalidad: 'evento' }));
      const id = await admisionRegistrada(admisiones);

      const res = await activar(admisiones, id, profesionalId);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ contratoId: c.id, cucon: c.cucon, modalidadContrato: 'evento' });

      await http().patch(`/contratos/${c.id as string}`).set(admin).send({ activo: false });
      expect((await http().get(`/admisiones/${id}`).set(admisiones)).body.cucon).toBe(c.cucon);
    });

    it('asks the clerk to choose when several contracts are in force', async () => {
      const { admin, admisiones, sedeId, profesionalId } = await escenario();
      const { body: capita } = await http().post('/contratos').set(admin).send(contrato(sedeId));
      const { body: evento } = await http().post('/contratos').set(admin).send(contrato(sedeId, { modalidad: 'evento' }));
      const id = await admisionRegistrada(admisiones);

      const candidatos = await http().get(`/admisiones/${id}/contratos`).query({ fechaAtencion: hoyEnBogota() }).set(admisiones);
      expect(candidatos.body.map((c: { id: string }) => c.id).sort()).toEqual([capita.id, evento.id].sort());

      const sinElegir = await activar(admisiones, id, profesionalId);
      expect(sinElegir.status).toBe(400);
      expect(sinElegir.body.message).toBe('Hay varios contratos vigentes para esta EPS, régimen y sede; elija uno.');

      const elegido = await activar(admisiones, id, profesionalId, { contratoId: evento.id });
      expect(elegido.body).toMatchObject({ contratoId: evento.id, modalidadContrato: 'evento' });
    });

    it('refuses a contract that does not apply to the admission', async () => {
      const { admin, admisiones, sedeId, profesionalId } = await escenario();
      const { body: otroRegimen } = await http().post('/contratos').set(admin).send(contrato(sedeId, { regimen: 'subsidiado' }));
      const id = await admisionRegistrada(admisiones);
      const res = await activar(admisiones, id, profesionalId, { contratoId: otroRegimen.id });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('El contrato no está vigente para esta admisión.');
    });

    it('activates without contract when none is in force (particular)', async () => {
      const { admin, admisiones, sedeId, profesionalId } = await escenario();
      await http().post('/contratos').set(admin).send(contrato(sedeId, { fechaInicio: `${anio - 2}-01-01`, fechaFin: `${anio - 1}-12-31` }));
      const id = await admisionRegistrada(admisiones);
      const res = await activar(admisiones, id, profesionalId);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ contratoId: null, cucon: null, modalidadContrato: null });
    });
  });
});
