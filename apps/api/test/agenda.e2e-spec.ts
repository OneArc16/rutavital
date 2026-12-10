import { hoyEnBogota } from '@rutavital/shared';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createTestApp, createUser, grantRole, loginWithMfa, TEST_EPS, TEST_MUNICIPIO, type TestContext } from './support/app.js';

function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

describe('daily agenda and professional tray (Fase 2 S7)', () => {
  let ctx: TestContext;
  let http: () => ReturnType<typeof request>;
  let admisiones: Record<string, string>;
  let sedeId: string;
  const hoy = hoyEnBogota();
  const manana = sumarDias(hoy, 1);
  const ids: Record<string, string> = {};
  let medico: { id: string; usuario: string; password: string; profesionalId: string };
  let enfermeraId: string;

  async function login(usuario: string, password: string, sede: string) {
    const { body } = await http().post('/auth/login').send({ usuario, password });
    return { Authorization: `Bearer ${body.accessToken as string}`, 'x-sede-id': sede };
  }

  let seq = 0;
  async function admisionActiva(nombre: string, profesionalId: string, fechaAtencion: string) {
    seq += 1;
    const p = await ctx.prisma.paciente.create({
      data: {
        tipoDoc: 'CC',
        numDoc: `AG${Date.now().toString().slice(-8)}${seq}`,
        primerApellido: 'Prueba',
        primerNombre: nombre,
        fechaNacimiento: new Date('1985-06-01T00:00:00Z'),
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
    const reg = await http().post('/admisiones').set(admisiones).send({ pacienteId: p.id });
    await http()
      .post(`/admisiones/${reg.body.id as string}/activar`)
      .set(admisiones)
      .send({ tipoAtencion: 'ruta_pym', profesionalId, fechaAtencion });
    return reg.body.id as string;
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    http = () => request(ctx.app.getHttpServer() as App);

    const admisionista = await createUser(ctx.prisma);
    sedeId = await grantRole(ctx.prisma, admisionista.id, 'admisionista');
    admisiones = await login(admisionista.usuario, admisionista.password, sedeId);

    const m = await createUser(ctx.prisma, { password: 'Clave-Medico-2026!' });
    await grantRole(ctx.prisma, m.id, 'medico', sedeId);
    const pm = await ctx.prisma.profesional.create({ data: { usuarioId: m.id, registroRethus: `AGM${m.id.slice(-10)}`, profesion: 'medicina' } });
    await ctx.prisma.usuario.update({ where: { id: m.id }, data: { apellidos: 'Álvarez' } });
    medico = { ...m, profesionalId: pm.id };

    const e = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, e.id, 'enfermeria', sedeId);
    await ctx.prisma.usuario.update({ where: { id: e.id }, data: { apellidos: 'Zapata' } });
    enfermeraId = (await ctx.prisma.profesional.create({ data: { usuarioId: e.id, registroRethus: `AGE${e.id.slice(-10)}`, profesion: 'enfermeria' } })).id;

    // Arrival order = activation order.
    ids.primero = await admisionActiva('Primero', medico.profesionalId, hoy);
    ids.enfermeria = await admisionActiva('Enfermeria', enfermeraId, hoy);
    ids.segundo = await admisionActiva('Segundo', medico.profesionalId, hoy);
    ids.anulada = await admisionActiva('Anulada', medico.profesionalId, hoy);
    await http().post(`/admisiones/${ids.anulada}/anular`).set(admisiones).send({ motivo: 'Paciente canceló' });
    ids.manana = await admisionActiva('Manana', medico.profesionalId, manana);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  describe('agenda', () => {
    it('lists the day by professional, with every state', async () => {
      const res = await http().get('/agenda').set(admisiones);
      expect(res.status).toBe(200);
      expect(res.body.fecha).toBe(hoy);
      expect(res.body.profesionales.map((g: { profesional: { id: string } }) => g.profesional.id)).toEqual([
        medico.profesionalId,
        enfermeraId,
      ]);
      const delMedico = res.body.profesionales[0].admisiones as { id: string; estado: string; paciente: { primerNombre: string } }[];
      expect(delMedico.map((a) => [a.paciente.primerNombre, a.estado])).toEqual([
        ['Primero', 'activada'],
        ['Segundo', 'activada'],
        ['Anulada', 'anulada'],
      ]);
    });

    it('filters by date and professional', async () => {
      const otroDia = await http().get('/agenda').query({ fecha: manana }).set(admisiones);
      expect(otroDia.body.profesionales[0].admisiones.map((a: { id: string }) => a.id)).toEqual([ids.manana]);

      const soloEnfermeria = await http().get('/agenda').query({ profesionalId: enfermeraId }).set(admisiones);
      expect(soloEnfermeria.body.profesionales).toHaveLength(1);
      expect(soloEnfermeria.body.profesionales[0].admisiones.map((a: { id: string }) => a.id)).toEqual([ids.enfermeria]);
    });

    it('rejects an invalid date', async () => {
      expect((await http().get('/agenda').query({ fecha: '2026-02-30' }).set(admisiones)).status).toBe(400);
    });

    it('shows nothing of another sede', async () => {
      const otro = await createUser(ctx.prisma);
      const otraSede = await grantRole(ctx.prisma, otro.id, 'admisionista');
      const res = await http().get('/agenda').set(await login(otro.usuario, otro.password, otraSede));
      expect(res.body.profesionales).toEqual([]);
    });
  });

  describe('professional tray', () => {
    it('shows only today’s activated patients of the professional, in arrival order', async () => {
      const headers = await loginWithMfa(ctx, medico, sedeId);
      const res = await http().get('/bandeja').set(headers);
      expect(res.status).toBe(200);
      expect(res.body.map((a: { id: string }) => a.id)).toEqual([ids.primero, ids.segundo]);
      expect(res.body[0]).toMatchObject({ estado: 'activada', cursoVida: 'adultez', paciente: { primerNombre: 'Primero' } });
    });

    it('refuses users without a professional record', async () => {
      const auditor = await createUser(ctx.prisma);
      const sede = await grantRole(ctx.prisma, auditor.id, 'auditor_medico');
      const rol = await ctx.prisma.rol.findUniqueOrThrow({ where: { codigo: 'auditor_medico' } });
      const permiso = await ctx.prisma.permiso.findUniqueOrThrow({ where: { codigo: 'hc.escribir' } });
      await ctx.prisma.rolPermiso.create({ data: { rolId: rol.id, permisoId: permiso.id } });
      try {
        const res = await http().get('/bandeja').set(await login(auditor.usuario, auditor.password, sede));
        expect(res.status).toBe(403);
        expect(res.body.message).toBe('Su usuario no está registrado como profesional.');
      } finally {
        await ctx.prisma.rolPermiso.delete({ where: { rolId_permisoId: { rolId: rol.id, permisoId: permiso.id } } });
      }
    });

    it('requires hc.escribir: an admissions clerk has no tray', async () => {
      expect((await http().get('/bandeja').set(admisiones)).status).toBe(403);
    });
  });
});
