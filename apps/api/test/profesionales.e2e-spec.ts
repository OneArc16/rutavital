import request from 'supertest';
import type { App } from 'supertest/types.js';
import { adminSession, createSede, createTestApp, createUser, grantRole, type TestContext } from './support/app.js';

let seq = 0;
const rethus = () => `RT${Date.now().toString().slice(-7)}${(seq += 1)}`;

describe('professionals (Fase 2 S6)', () => {
  let ctx: TestContext;
  let http: () => ReturnType<typeof request>;
  let headers: Record<string, string>;
  let sedeId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    http = () => request(ctx.app.getHttpServer() as App);
    ({ headers, sedeId } = await adminSession(ctx));
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  async function usuarioCon(rol: string, sede = sedeId) {
    const u = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, u.id, rol, sede);
    return u;
  }
  const registrar = (id: string, body: object) => http().put(`/usuarios/${id}/profesional`).set(headers).send(body);

  describe('registration by an administrator', () => {
    it('registers the ReTHUS, profession and specialty, and audits it', async () => {
      const medico = await usuarioCon('medico');
      const codigo = rethus();
      const res = await registrar(medico.id, { registroRethus: codigo, profesion: 'medicina', especialidad: 'Medicina familiar' });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ usuarioId: medico.id, registroRethus: codigo, profesion: 'medicina', activo: true });
      const audit = await ctx.prisma.auditoria.findFirstOrThrow({ where: { entidad: 'profesional', usuarioId: { not: null } } });
      expect(audit.accion).toBe('crear');
    });

    it('updates an existing record (one per user) and can deactivate it', async () => {
      const enfermera = await usuarioCon('enfermeria');
      await registrar(enfermera.id, { registroRethus: rethus(), profesion: 'enfermeria' });
      const res = await registrar(enfermera.id, { registroRethus: rethus(), profesion: 'enfermeria', activo: false });

      expect(res.status).toBe(200);
      expect(res.body.activo).toBe(false);
      expect(await ctx.prisma.profesional.count({ where: { usuarioId: enfermera.id } })).toBe(1);
    });

    it('rejects a ReTHUS number already used by another professional', async () => {
      const codigo = rethus();
      await registrar((await usuarioCon('medico')).id, { registroRethus: codigo, profesion: 'medicina' });
      const res = await registrar((await usuarioCon('medico')).id, { registroRethus: codigo, profesion: 'medicina' });
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('Ese registro ReTHUS ya pertenece a otro profesional.');
    });

    it('validates the body', async () => {
      const u = await usuarioCon('medico');
      expect((await registrar(u.id, { registroRethus: rethus(), profesion: 'cirugia' })).status).toBe(400);
      expect((await registrar(u.id, { registroRethus: 'a', profesion: 'medicina' })).status).toBe(400);
    });

    it('only reaches users of the sedes the administrator manages', async () => {
      const ajeno = await usuarioCon('medico', await createSede(ctx.prisma));
      const res = await registrar(ajeno.id, { registroRethus: rethus(), profesion: 'medicina' });
      expect(res.status).toBe(403);
    });
  });

  describe('professionals available in the active sede', () => {
    it('lists active professionals with an active user and a role in the sede', async () => {
      const sede = await createSede(ctx.prisma);
      const admin = await adminSession(ctx);
      await grantRole(ctx.prisma, admin.admin.id, 'administrador', sede);
      const h = { ...admin.headers, 'x-sede-id': sede };

      const medico = await usuarioCon('medico', sede);
      const enfermera = await usuarioCon('enfermeria', sede);
      const inactivo = await usuarioCon('medico', sede);
      const sinRegistro = await usuarioCon('medico', sede);
      const deOtraSede = await usuarioCon('medico');
      const reg = (id: string, profesion: string, extra: object = {}) =>
        http().put(`/usuarios/${id}/profesional`).set(h).send({ registroRethus: rethus(), profesion, ...extra });
      await reg(medico.id, 'medicina');
      await reg(enfermera.id, 'enfermeria');
      await reg(inactivo.id, 'medicina', { activo: false });
      await http().put(`/usuarios/${deOtraSede.id}/profesional`).set(headers).send({ registroRethus: rethus(), profesion: 'medicina' });
      void sinRegistro;

      const admisionista = await usuarioCon('admisionista', sede);
      const { body } = await http().post('/auth/login').send({ usuario: admisionista.usuario, password: admisionista.password });
      const res = await http()
        .get('/profesionales')
        .set({ Authorization: `Bearer ${body.accessToken as string}`, 'x-sede-id': sede });

      expect(res.status).toBe(200);
      expect(res.body.map((p: { usuarioId: string }) => p.usuarioId).sort()).toEqual([medico.id, enfermera.id].sort());
      expect(res.body.find((p: { usuarioId: string }) => p.usuarioId === enfermera.id)).toMatchObject({
        profesion: 'enfermeria',
        nombre: 'Test User',
      });
    });
  });
});
