import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createTestApp, createUser, refreshCookie, type TestContext } from './support/app.js';

const LOGIN_FAILED = 'Usuario o contraseña incorrectos.';

describe('authentication and sessions (S4)', () => {
  let ctx: TestContext;
  let http: () => ReturnType<typeof request>;

  beforeAll(async () => {
    ctx = await createTestApp();
    http = () => request(ctx.app.getHttpServer() as App);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  async function login(usuario: string, password: string) {
    return http().post('/auth/login').send({ usuario, password });
  }

  async function auditActions(usuarioId: string) {
    const rows = await ctx.prisma.auditoria.findMany({ where: { usuarioId }, orderBy: { fecha: 'asc' } });
    return rows.map((r) => r.accion);
  }

  describe('login', () => {
    it('returns a 15-minute access token and a secure refresh cookie', async () => {
      const user = await createUser(ctx.prisma);
      const res = await login(user.usuario, user.password);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ expiresIn: 900, debeCambiarContrasena: false });
      expect(typeof res.body.accessToken).toBe('string');
      const cookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('rv_refresh='));
      expect(cookie).toMatch(/HttpOnly/);
      expect(cookie).toMatch(/Secure/);
      expect(cookie).toMatch(/SameSite=Strict/);
      expect(cookie).toMatch(/Path=\/auth/);

      const sesiones = await ctx.prisma.sesion.findMany({ where: { usuarioId: user.id } });
      expect(sesiones).toHaveLength(1);
      expect(sesiones[0].refreshHash).not.toContain(refreshCookie(res.headers['set-cookie']).split('=')[1]);
      expect(await auditActions(user.id)).toEqual(['login_exitoso']);
    });

    it('accepts the access token on protected routes', async () => {
      const user = await createUser(ctx.prisma);
      const { body } = await login(user.usuario, user.password);

      const me = await http().get('/auth/me').set('Authorization', `Bearer ${body.accessToken}`);
      expect(me.status).toBe(200);
      expect(me.body).toMatchObject({ id: user.id, usuario: user.usuario });
    });

    it('rejects protected routes without a valid token', async () => {
      expect((await http().get('/auth/me')).status).toBe(401);
      expect((await http().get('/auth/me').set('Authorization', 'Bearer not-a-jwt')).status).toBe(401);
    });

    it('uses the same generic error for a wrong password and an unknown user', async () => {
      const user = await createUser(ctx.prisma);
      const wrong = await login(user.usuario, 'Otra-Clave-Mala-1');
      const unknown = await login('no-existe-nadie', 'Otra-Clave-Mala-1');

      expect(wrong.status).toBe(401);
      expect(unknown.status).toBe(401);
      expect(wrong.body.message).toBe(LOGIN_FAILED);
      expect(unknown.body.message).toBe(LOGIN_FAILED);
      expect(await auditActions(user.id)).toEqual(['login_fallido']);
    });

    it('rejects an invalid body with 400', async () => {
      expect((await http().post('/auth/login').send({ usuario: 'x' })).status).toBe(400);
    });

    it('rejects a deactivated user with the generic error', async () => {
      const user = await createUser(ctx.prisma, { activo: false });
      const res = await login(user.usuario, user.password);
      expect(res.status).toBe(401);
      expect(res.body.message).toBe(LOGIN_FAILED);
    });

    it('locks the account for 15 minutes after 5 consecutive failures', async () => {
      const user = await createUser(ctx.prisma);
      for (let i = 0; i < 5; i++) await login(user.usuario, 'Otra-Clave-Mala-1');

      const locked = await login(user.usuario, user.password);
      expect(locked.status).toBe(401);
      expect(locked.body.message).toBe(LOGIN_FAILED);

      const row = await ctx.prisma.usuario.findUniqueOrThrow({ where: { id: user.id } });
      const minutes = (row.bloqueadoHasta!.getTime() - Date.now()) / 60_000;
      expect(minutes).toBeGreaterThan(14);
      expect(minutes).toBeLessThanOrEqual(15);
      expect(await auditActions(user.id)).toContain('bloqueo');

      await ctx.prisma.usuario.update({ where: { id: user.id }, data: { bloqueadoHasta: new Date(Date.now() - 1000) } });
      expect((await login(user.usuario, user.password)).status).toBe(200);
    });

    it('resets the failure counter after a successful login', async () => {
      const user = await createUser(ctx.prisma);
      for (let i = 0; i < 4; i++) await login(user.usuario, 'Otra-Clave-Mala-1');
      expect((await login(user.usuario, user.password)).status).toBe(200);
      for (let i = 0; i < 4; i++) await login(user.usuario, 'Otra-Clave-Mala-1');
      expect((await login(user.usuario, user.password)).status).toBe(200);
    });
  });

  describe('refresh', () => {
    it('rotates the refresh token and issues a new access token', async () => {
      const user = await createUser(ctx.prisma);
      const first = await login(user.usuario, user.password);
      const cookie1 = refreshCookie(first.headers['set-cookie']);

      const res = await http().post('/auth/refresh').set('Cookie', cookie1);
      expect(res.status).toBe(200);
      expect(typeof res.body.accessToken).toBe('string');
      expect(refreshCookie(res.headers['set-cookie'])).not.toBe(cookie1);
    });

    it('rejects a missing cookie', async () => {
      expect((await http().post('/auth/refresh')).status).toBe(401);
    });

    it('revokes the session when an old refresh token is reused after the grace window', async () => {
      const user = await createUser(ctx.prisma);
      const cookie1 = refreshCookie((await login(user.usuario, user.password)).headers['set-cookie']);
      const cookie2 = refreshCookie((await http().post('/auth/refresh').set('Cookie', cookie1)).headers['set-cookie']);
      await ctx.prisma.sesion.updateMany({
        where: { usuarioId: user.id },
        data: { ultimaActividad: new Date(Date.now() - 60_000) },
      });

      expect((await http().post('/auth/refresh').set('Cookie', cookie1)).status).toBe(401);
      expect((await http().post('/auth/refresh').set('Cookie', cookie2)).status).toBe(401);
      const [sesion] = await ctx.prisma.sesion.findMany({ where: { usuarioId: user.id } });
      expect(sesion.revocada).toBe(true);
      expect(sesion.motivoRevocacion).toBe('reutilizacion_refresh');
    });

    it('does not revoke when two tabs refresh at the same time', async () => {
      const user = await createUser(ctx.prisma);
      const cookie1 = refreshCookie((await login(user.usuario, user.password)).headers['set-cookie']);
      const cookie2 = refreshCookie((await http().post('/auth/refresh').set('Cookie', cookie1)).headers['set-cookie']);

      expect((await http().post('/auth/refresh').set('Cookie', cookie1)).status).toBe(409);
      expect((await http().post('/auth/refresh').set('Cookie', cookie2)).status).toBe(200);
    });

    it('closes the session after 60 minutes without activity', async () => {
      const user = await createUser(ctx.prisma);
      const res = await login(user.usuario, user.password);
      const [sesion] = await ctx.prisma.sesion.findMany({ where: { usuarioId: user.id } });
      await ctx.redis.del(`rv:sesion:${sesion.id}:activa`);

      const refresh = await http().post('/auth/refresh').set('Cookie', refreshCookie(res.headers['set-cookie']));
      expect(refresh.status).toBe(401);
      const after = await ctx.prisma.sesion.findUniqueOrThrow({ where: { id: sesion.id } });
      expect(after.motivoRevocacion).toBe('inactividad');
    });

    it('sets a 60-minute inactivity window that protected requests renew', async () => {
      const user = await createUser(ctx.prisma);
      const { body } = await login(user.usuario, user.password);
      const [sesion] = await ctx.prisma.sesion.findMany({ where: { usuarioId: user.id } });
      const key = `rv:sesion:${sesion.id}:activa`;

      await ctx.redis.expire(key, 10);
      await http().get('/auth/me').set('Authorization', `Bearer ${body.accessToken}`);
      const ttl = await ctx.redis.ttl(key);
      expect(ttl).toBeGreaterThan(3590);
      expect(ttl).toBeLessThanOrEqual(3600);
    });

    it('an access token obtained by refresh cannot revive an idle session', async () => {
      const user = await createUser(ctx.prisma);
      const first = await login(user.usuario, user.password);
      const refreshed = await http().post('/auth/refresh').set('Cookie', refreshCookie(first.headers['set-cookie']));
      const [sesion] = await ctx.prisma.sesion.findMany({ where: { usuarioId: user.id } });
      await ctx.redis.del(`rv:sesion:${sesion.id}:activa`);

      const me = await http().get('/auth/me').set('Authorization', `Bearer ${refreshed.body.accessToken}`);
      expect(me.status).toBe(401);
      const after = await ctx.prisma.sesion.findUniqueOrThrow({ where: { id: sesion.id } });
      expect(after.revocada).toBe(true);
      expect(after.motivoRevocacion).toBe('inactividad');
      expect(
        (await http().post('/auth/refresh').set('Cookie', refreshCookie(refreshed.headers['set-cookie']))).status,
      ).toBe(401);
    });

    it('caps the session at 12 hours even with activity', async () => {
      const user = await createUser(ctx.prisma);
      const res = await login(user.usuario, user.password);
      const [sesion] = await ctx.prisma.sesion.findMany({ where: { usuarioId: user.id } });
      const hours = (sesion.expira.getTime() - sesion.creada.getTime()) / 3_600_000;
      expect(hours).toBeCloseTo(12, 2);

      await ctx.prisma.sesion.update({ where: { id: sesion.id }, data: { expira: new Date(Date.now() - 1000) } });
      expect((await http().post('/auth/refresh').set('Cookie', refreshCookie(res.headers['set-cookie']))).status).toBe(401);
    });
  });

  describe('logout', () => {
    it('revokes the session: refresh and access token stop working', async () => {
      const user = await createUser(ctx.prisma);
      const res = await login(user.usuario, user.password);
      const auth = `Bearer ${res.body.accessToken}`;
      const cookie = refreshCookie(res.headers['set-cookie']);

      expect((await http().post('/auth/logout').set('Authorization', auth)).status).toBe(204);
      expect((await http().get('/auth/me').set('Authorization', auth)).status).toBe(401);
      expect((await http().post('/auth/refresh').set('Cookie', cookie)).status).toBe(401);
      expect(await auditActions(user.id)).toEqual(['login_exitoso', 'logout']);
    });
  });

  describe('password change', () => {
    it('only allows changing the password while a change is pending', async () => {
      const user = await createUser(ctx.prisma, { debeCambiarContrasena: true });
      const res = await login(user.usuario, user.password);
      expect(res.body.debeCambiarContrasena).toBe(true);
      const auth = `Bearer ${res.body.accessToken}`;

      const me = await http().get('/auth/me').set('Authorization', auth);
      expect(me.status).toBe(403);
      expect(me.body.message).toBe('Debe cambiar su contraseña antes de continuar.');

      const change = await http()
        .post('/auth/change-password')
        .set('Authorization', auth)
        .send({ actual: user.password, nueva: 'Nueva-Clave-Larga-77' });
      expect(change.status).toBe(204);

      const row = await ctx.prisma.usuario.findUniqueOrThrow({ where: { id: user.id } });
      expect(row.debeCambiarContrasena).toBe(false);
      expect((await login(user.usuario, 'Nueva-Clave-Larga-77')).status).toBe(200);
    });

    it('closes every session immediately, on every device', async () => {
      const user = await createUser(ctx.prisma);
      const deviceA = await login(user.usuario, user.password);
      const deviceB = await login(user.usuario, user.password);

      const change = await http()
        .post('/auth/change-password')
        .set('Authorization', `Bearer ${deviceA.body.accessToken}`)
        .send({ actual: user.password, nueva: 'Nueva-Clave-Larga-88' });
      expect(change.status).toBe(204);

      expect((await http().get('/auth/me').set('Authorization', `Bearer ${deviceB.body.accessToken}`)).status).toBe(401);
      expect((await http().get('/auth/me').set('Authorization', `Bearer ${deviceA.body.accessToken}`)).status).toBe(401);
      expect(
        (await http().post('/auth/refresh').set('Cookie', refreshCookie(deviceB.headers['set-cookie']))).status,
      ).toBe(401);
      const open = await ctx.prisma.sesion.count({ where: { usuarioId: user.id, revocada: false } });
      expect(open).toBe(0);
      expect(await auditActions(user.id)).toContain('revocacion');
    });

    it('rejects a weak new password with the policy messages', async () => {
      const user = await createUser(ctx.prisma);
      const { body } = await login(user.usuario, user.password);

      const res = await http()
        .post('/auth/change-password')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .send({ actual: user.password, nueva: 'corta' });
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('La contraseña debe tener al menos 12 caracteres.');
    });

    it('rejects a wrong current password and keeps the old one', async () => {
      const user = await createUser(ctx.prisma);
      const { body } = await login(user.usuario, user.password);

      const res = await http()
        .post('/auth/change-password')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .send({ actual: 'No-Es-La-Actual-1', nueva: 'Nueva-Clave-Larga-99' });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('La contraseña actual no es correcta.');
      expect((await login(user.usuario, user.password)).status).toBe(200);
    });
  });

  describe('health stays public', () => {
    it('does not require a token', async () => {
      expect((await http().get('/health')).status).toBe(200);
    });
  });
});
