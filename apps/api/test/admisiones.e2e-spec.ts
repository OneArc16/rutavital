import { hoyEnBogota } from '@rutavital/shared';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createSede, createTestApp, createUser, grantRole, TEST_EPS, TEST_MUNICIPIO, type TestContext } from './support/app.js';

const ESTADO_INVALIDO = 'La admisión no está en un estado que permita esta acción.';

describe('admissions API (Fase 2 S1, S2, S4)', () => {
  let ctx: TestContext;
  let http: () => ReturnType<typeof request>;
  let headers: Record<string, string>;
  let sedeId: string;
  let profesionalId: string;
  let profesionalOtraSede: string;

  async function login(usuario: string, password: string, sede: string) {
    const { body } = await http().post('/auth/login').send({ usuario, password });
    return { Authorization: `Bearer ${body.accessToken as string}`, 'x-sede-id': sede };
  }

  async function profesionalEn(sede: string, profesion: 'medicina' | 'enfermeria' = 'medicina') {
    const u = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, u.id, profesion === 'medicina' ? 'medico' : 'enfermeria', sede);
    const p = await ctx.prisma.profesional.create({ data: { usuarioId: u.id, registroRethus: `R${u.id.slice(-12)}`, profesion } });
    return p.id;
  }

  let seq = 0;
  async function paciente(fechaNacimiento = '1996-03-15', sexoBiologico: 'H' | 'M' = 'M') {
    seq += 1;
    return ctx.prisma.paciente.create({
      data: {
        tipoDoc: 'CC',
        numDoc: `AD${Date.now().toString().slice(-8)}${seq}`,
        primerApellido: 'Gómez',
        primerNombre: 'Laura',
        fechaNacimiento: new Date(`${fechaNacimiento}T00:00:00Z`),
        sexoBiologico,
        regimen: 'contributivo',
        epsCodigo: TEST_EPS,
        etnia: 'ninguna',
        discapacidad: 'ninguna',
        municipioDivipola: TEST_MUNICIPIO,
        zona: 'U',
        autorizacionDatosEn: new Date(),
      },
    });
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    http = () => request(ctx.app.getHttpServer() as App);
    const admisionista = await createUser(ctx.prisma);
    sedeId = await grantRole(ctx.prisma, admisionista.id, 'admisionista');
    headers = await login(admisionista.usuario, admisionista.password, sedeId);
    profesionalId = await profesionalEn(sedeId);
    profesionalOtraSede = await profesionalEn(await createSede(ctx.prisma));
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const registrar = async (pacienteId?: string) =>
    http()
      .post('/admisiones')
      .set(headers)
      .send({ pacienteId: pacienteId ?? (await paciente()).id });
  const activar = (id: string, body: object) =>
    http()
      .post(`/admisiones/${id}/activar`)
      .set(headers)
      .send({ tipoAtencion: 'ruta_pym', profesionalId, fechaAtencion: hoyEnBogota(), ...body });

  describe('register', () => {
    it('registers an admission in the active sede and audits it', async () => {
      const res = await registrar();
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ estado: 'registrada', sedeId, profesional: null, paciente: { primerNombre: 'Laura' } });
      const audit = await ctx.prisma.auditoria.findFirstOrThrow({ where: { entidad: 'admision', entidadId: res.body.id } });
      expect(audit).toMatchObject({ accion: 'crear', sedeId });
    });

    it('answers 404 for an unknown patient', async () => {
      const res = await registrar(crypto.randomUUID());
      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Paciente no encontrado.');
    });

    it('requires admision.gestionar', async () => {
      const auditor = await createUser(ctx.prisma);
      const sede = await grantRole(ctx.prisma, auditor.id, 'auditor_medico');
      const h = await login(auditor.usuario, auditor.password, sede);
      expect((await http().post('/admisiones').set(h).send({ pacienteId: (await paciente()).id })).status).toBe(403);
    });
  });

  describe('activate', () => {
    it('computes the life course and snapshots EPS and regime', async () => {
      const p = await paciente('1996-03-15');
      const { body } = await registrar(p.id);
      const res = await activar(body.id, { numeroAutorizacion: 'AUT-77' });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        estado: 'activada',
        tipoAtencion: 'ruta_pym',
        cursoVida: 'adultez', // 30 years old (29–59)
        fechaAtencion: hoyEnBogota(),
        epsCodigo: TEST_EPS,
        regimen: 'contributivo',
        numeroAutorizacion: 'AUT-77',
        profesional: { id: profesionalId, profesion: 'medicina' },
      });

      await ctx.prisma.paciente.update({ where: { id: p.id }, data: { regimen: 'no_asegurado', epsCodigo: null } });
      const after = await http().get(`/admisiones/${body.id as string}`).set(headers);
      expect(after.body).toMatchObject({ epsCodigo: TEST_EPS, regimen: 'contributivo' });
    });

    it('computes early childhood for a 3-year-old', async () => {
      const [y, m, d] = hoyEnBogota().split('-');
      const { body } = await registrar((await paciente(`${Number(y) - 3}-${m}-${d === '29' && m === '02' ? '28' : d}`)).id);
      expect((await activar(body.id, {})).body.cursoVida).toBe('primera_infancia');
    });

    it('rejects a professional who does not work in the sede, a past date and an unknown type', async () => {
      const { body } = await registrar();
      const otra = await activar(body.id, { profesionalId: profesionalOtraSede });
      expect(otra.status).toBe(400);
      expect(otra.body.message).toBe('El profesional no atiende en esta sede.');

      const pasada = await activar(body.id, { fechaAtencion: '2020-01-01' });
      expect(pasada.status).toBe(400);
      expect(pasada.body.message).toBe('La fecha de atención no puede ser anterior a hoy.');

      expect((await activar(body.id, { tipoAtencion: 'cirugia' })).status).toBe(400);
    });

    it('accepts a nursing professional', async () => {
      const enfermera = await profesionalEn(sedeId, 'enfermeria');
      const { body } = await registrar();
      const res = await activar(body.id, { profesionalId: enfermera });
      expect(res.status).toBe(200);
      expect(res.body.profesional.profesion).toBe('enfermeria');
    });

    it('does not activate the maternal route for a male patient', async () => {
      const { body } = await registrar((await paciente('1990-01-01', 'H')).id);
      const res = await activar(body.id, { tipoAtencion: 'materno_perinatal' });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('La ruta materno perinatal no aplica a pacientes de sexo biológico hombre.');
    });

    it('activates only once', async () => {
      const { body } = await registrar();
      expect((await activar(body.id, {})).status).toBe(200);
      const again = await activar(body.id, {});
      expect(again.status).toBe(409);
      expect(again.body.message).toBe(ESTADO_INVALIDO);
    });
  });

  describe('cancel and no-show', () => {
    it('cancels with a reason, before the professional opens the attention', async () => {
      const { body } = await registrar();
      await activar(body.id, {});
      expect((await http().post(`/admisiones/${body.id as string}/anular`).set(headers).send({})).status).toBe(400);

      const res = await http().post(`/admisiones/${body.id as string}/anular`).set(headers).send({ motivo: 'Paciente reprogramó la cita' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ estado: 'anulada', motivoAnulacion: 'Paciente reprogramó la cita' });
      expect((await http().post(`/admisiones/${body.id as string}/no-asistio`).set(headers)).status).toBe(409);
    });

    it('marks a no-show only after activation', async () => {
      const { body } = await registrar();
      expect((await http().post(`/admisiones/${body.id as string}/no-asistio`).set(headers)).status).toBe(409);
      await activar(body.id, {});
      const res = await http().post(`/admisiones/${body.id as string}/no-asistio`).set(headers);
      expect(res.status).toBe(200);
      expect(res.body.estado).toBe('no_asistio');
    });

    it('rejects concurrent activations: exactly one wins', async () => {
      const { body } = await registrar();
      const results = await Promise.all([activar(body.id, {}), activar(body.id, {})]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    });
  });

  describe('per-sede isolation', () => {
    it('another sede cannot see or act on the admission', async () => {
      const { body } = await registrar();
      const otro = await createUser(ctx.prisma);
      const otraSede = await grantRole(ctx.prisma, otro.id, 'admisionista');
      const h = await login(otro.usuario, otro.password, otraSede);

      expect((await http().get(`/admisiones/${body.id as string}`).set(h)).status).toBe(404);
      expect((await http().post(`/admisiones/${body.id as string}/anular`).set(h).send({ motivo: 'Intento ajeno' })).status).toBe(404);
    });
  });
});
