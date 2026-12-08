import request from 'supertest';
import type { App } from 'supertest/types.js';
import { adminSession, createSede, createTestApp, createUser, grantRole, type TestContext } from './support/app.js';

let seq = 0;
const nuevo = (extra: object = {}) => {
  seq += 1;
  const usuario = `nuevo${Date.now().toString(36)}${seq}`;
  return { usuario, email: `${usuario}@ips.test`, nombres: 'Laura', apellidos: 'Ríos', ...extra };
};

describe('user administration (T9)', () => {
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

  const crear = (body: object) => http().post('/usuarios').set(headers).send(body);

  describe('create', () => {
    it('creates a user with roles and returns a one-time temporary password', async () => {
      const body = nuevo({ asignaciones: [{ rol: 'admisionista', sedeId }] });
      const res = await crear(body);

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ usuario: body.usuario, activo: true, asignaciones: [{ rol: 'admisionista', sedeId }] });
      expect(res.body.contrasenaTemporal).toMatch(/^.{16,}$/);
      expect(res.body.passwordHash).toBeUndefined();

      const login = await http().post('/auth/login').send({ usuario: body.usuario, password: res.body.contrasenaTemporal });
      expect(login.status).toBe(200);
      expect(login.body.debeCambiarContrasena).toBe(true);
    });

    it('never writes the temporary password to the audit trail', async () => {
      const res = await crear(nuevo());
      const rows = await ctx.prisma.auditoria.findMany({ where: { entidad: 'usuario', entidadId: res.body.id } });
      expect(rows.map((r) => r.accion)).toContain('crear');
      expect(JSON.stringify(rows)).not.toContain(res.body.contrasenaTemporal);
    });

    it('rejects a duplicate username or email', async () => {
      const body = nuevo();
      await crear(body);
      const dup = await crear({ ...nuevo(), usuario: body.usuario });
      expect(dup.status).toBe(409);
      expect(dup.body.message).toBe('El usuario o el correo ya existe.');
      expect((await crear({ ...nuevo(), email: body.email })).status).toBe(409);
    });

    it('rejects an unknown role', async () => {
      const res = await crear(nuevo({ asignaciones: [{ rol: 'superusuario', sedeId }] }));
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Rol desconocido: superusuario.');
    });

    it('only assigns roles in sedes where the administrator manages roles', async () => {
      const otraSede = await createSede(ctx.prisma);
      const res = await crear(nuevo({ asignaciones: [{ rol: 'admisionista', sedeId: otraSede }] }));
      expect(res.status).toBe(403);
      expect(res.body.message).toBe('No puede asignar roles en una sede que no administra.');
    });

    it('requires usuario.crear', async () => {
      const clerk = await createUser(ctx.prisma);
      const sede = await grantRole(ctx.prisma, clerk.id, 'admisionista');
      const { body } = await http().post('/auth/login').send({ usuario: clerk.usuario, password: clerk.password });
      const res = await http()
        .post('/usuarios')
        .set({ Authorization: `Bearer ${body.accessToken as string}`, 'x-sede-id': sede })
        .send(nuevo());
      expect(res.status).toBe(403);
    });
  });

  describe('list and edit', () => {
    it('lists users with their assignments and no secrets', async () => {
      const created = await crear(nuevo({ asignaciones: [{ rol: 'auditor_medico', sedeId }] }));
      const res = await http().get('/usuarios').set(headers);

      expect(res.status).toBe(200);
      const row = res.body.find((u: { id: string }) => u.id === created.body.id);
      expect(row).toMatchObject({ activo: true, totpActivo: false, asignaciones: [{ rol: 'auditor_medico', sedeId }] });
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|totpSecret|contrasenaTemporal/);
    });

    it('edits names and email, auditing the change', async () => {
      const created = await crear(nuevo());
      const res = await http()
        .patch(`/usuarios/${created.body.id as string}`)
        .set(headers)
        .send({ nombres: 'Laura Sofía', email: `cambio${seq}@ips.test` });

      expect(res.status).toBe(200);
      expect(res.body.nombres).toBe('Laura Sofía');
      const audit = await ctx.prisma.auditoria.findFirstOrThrow({ where: { accion: 'editar', entidadId: created.body.id } });
      expect(audit.antes).toMatchObject({ nombres: 'Laura' });
      expect(audit.despues).toMatchObject({ nombres: 'Laura Sofía' });
    });
  });

  describe('account actions (sessions closed at once)', () => {
    /** Creates a user through the API and logs them in with the new password. */
    async function usuarioConSesion() {
      const created = await crear(nuevo({ asignaciones: [{ rol: 'admisionista', sedeId }] }));
      const id = created.body.id as string;
      const password = 'Clave-Propia-2026!';
      const first = await http().post('/auth/login').send({ usuario: created.body.usuario, password: created.body.contrasenaTemporal });
      await http()
        .post('/auth/change-password')
        .set('Authorization', `Bearer ${first.body.accessToken as string}`)
        .send({ actual: created.body.contrasenaTemporal, nueva: password });
      const login = await http().post('/auth/login').send({ usuario: created.body.usuario, password });
      return { id, usuario: created.body.usuario as string, password, auth: `Bearer ${login.body.accessToken as string}` };
    }

    const me = (auth: string) => http().get('/auth/me').set('Authorization', auth);

    it('deactivating closes the sessions and blocks login; reactivating restores access', async () => {
      const u = await usuarioConSesion();
      expect((await me(u.auth)).status).toBe(200);

      const off = await http().post(`/usuarios/${u.id}/desactivar`).set(headers);
      expect(off.status).toBe(200);
      expect(off.body.activo).toBe(false);
      expect((await me(u.auth)).status).toBe(401);
      const blocked = await http().post('/auth/login').send({ usuario: u.usuario, password: u.password });
      expect(blocked.status).toBe(401);
      expect(blocked.body.message).toBe('Usuario o contraseña incorrectos.');
      const revocations = await ctx.prisma.auditoria.findMany({ where: { accion: 'revocacion', entidadId: u.id } });
      expect(revocations.map((r) => (r.detalle as { motivo: string }).motivo)).toContain('usuario_desactivado');

      expect((await http().post(`/usuarios/${u.id}/activar`).set(headers)).status).toBe(200);
      expect((await http().post('/auth/login').send({ usuario: u.usuario, password: u.password })).status).toBe(200);
    });

    it('an administrator cannot run account actions on themselves', async () => {
      const self = await http().get('/auth/me').set(headers);
      for (const accion of ['desactivar', 'restablecer-contrasena', 'restablecer-2fa']) {
        const res = await http().post(`/usuarios/${self.body.id as string}/${accion}`).set(headers);
        expect(res.status).toBe(400);
        expect(res.body.message).toBe('No puede aplicar esta acción a su propio usuario.');
      }
    });

    it('resetting the password unlocks the account, closes sessions and forces a change', async () => {
      const u = await usuarioConSesion();
      await ctx.prisma.usuario.update({ where: { id: u.id }, data: { bloqueadoHasta: new Date(Date.now() + 600_000) } });

      const res = await http().post(`/usuarios/${u.id}/restablecer-contrasena`).set(headers);
      expect(res.status).toBe(200);
      expect(res.body.contrasenaTemporal).toMatch(/^.{16,}$/);
      expect((await me(u.auth)).status).toBe(401);
      expect((await http().post('/auth/login').send({ usuario: u.usuario, password: u.password })).status).toBe(401);

      const login = await http().post('/auth/login').send({ usuario: u.usuario, password: res.body.contrasenaTemporal });
      expect(login.status).toBe(200);
      expect(login.body.debeCambiarContrasena).toBe(true);
      expect(JSON.stringify(await ctx.prisma.auditoria.findMany({ where: { entidadId: u.id } }))).not.toContain(
        res.body.contrasenaTemporal,
      );
    });

    it('resetting 2FA also issues a temporary password, so only the real user can enroll again', async () => {
      const u = await usuarioConSesion();
      await ctx.prisma.usuario.update({
        where: { id: u.id },
        data: { totpActivo: true, totpSecretCifrado: 'v1.x.y.z', totpUltimoPaso: 1 },
      });

      const res = await http().post(`/usuarios/${u.id}/restablecer-2fa`).set(headers);
      expect(res.status).toBe(200);
      const row = await ctx.prisma.usuario.findUniqueOrThrow({ where: { id: u.id } });
      expect(row).toMatchObject({ totpActivo: false, totpSecretCifrado: null, totpUltimoPaso: null, debeCambiarContrasena: true });
      expect((await me(u.auth)).status).toBe(401);
      expect((await http().post('/auth/login').send({ usuario: u.usuario, password: u.password })).status).toBe(401);

      const login = await http().post('/auth/login').send({ usuario: u.usuario, password: res.body.contrasenaTemporal });
      expect(login.body).toMatchObject({ debeCambiarContrasena: true });
      expect(login.body.requiere2fa).toBeUndefined();
    });

    it('answers 404 for an unknown user', async () => {
      expect((await http().post(`/usuarios/${crypto.randomUUID()}/desactivar`).set(headers)).status).toBe(404);
    });
  });
});
