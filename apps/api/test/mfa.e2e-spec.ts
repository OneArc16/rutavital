import request from 'supertest';
import type { App } from 'supertest/types.js';
import { generate } from 'otplib';
import { createTestApp, createUser, grantRole, refreshCookie, type TestContext } from './support/app.js';

const MFA_SETUP_REQUIRED = 'Debe configurar la verificación en dos pasos antes de continuar.';
const nowSeconds = () => Math.floor(Date.now() / 1000);
/** A valid code for the next 30-second step, so it never collides with a code already used in this step. */
const nextCode = (secret: string) => generate({ secret, epoch: nowSeconds() + 30 });

describe('two-factor authentication (S5)', () => {
  let ctx: TestContext;
  let http: () => ReturnType<typeof request>;

  beforeAll(async () => {
    ctx = await createTestApp();
    http = () => request(ctx.app.getHttpServer() as App);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const login = (usuario: string, password: string) => http().post('/auth/login').send({ usuario, password });
  const bearer = (token: string) => `Bearer ${token}`;

  /** Creates a user with the given role and completes TOTP enrollment; returns the secret. */
  async function enrolledUser(rol = 'administrador') {
    const user = await createUser(ctx.prisma);
    await grantRole(ctx.prisma, user.id, rol);
    const { body } = await login(user.usuario, user.password);
    const setup = await http().post('/auth/2fa/setup').set('Authorization', bearer(body.accessToken));
    const confirm = await http()
      .post('/auth/2fa/confirm')
      .set('Authorization', bearer(body.accessToken))
      .send({ codigo: await generate({ secret: setup.body.secret }) });
    expect(confirm.status).toBe(204);
    return { user, secret: setup.body.secret as string };
  }

  describe('who must use it', () => {
    it('administrador without 2FA can only configure it', async () => {
      const user = await createUser(ctx.prisma);
      await grantRole(ctx.prisma, user.id, 'administrador');

      const res = await login(user.usuario, user.password);
      expect(res.status).toBe(200);
      expect(res.body.configurar2fa).toBe(true);

      const me = await http().get('/auth/me').set('Authorization', bearer(res.body.accessToken));
      expect(me.status).toBe(403);
      expect(me.body.message).toBe(MFA_SETUP_REQUIRED);
    });

    it('a professional who signs (hc.firmar) must use it too', async () => {
      const user = await createUser(ctx.prisma);
      await grantRole(ctx.prisma, user.id, 'medico');
      expect((await login(user.usuario, user.password)).body.configurar2fa).toBe(true);
    });

    it('admisionista is not forced to use it', async () => {
      const user = await createUser(ctx.prisma);
      await grantRole(ctx.prisma, user.id, 'admisionista');
      const res = await login(user.usuario, user.password);
      expect(res.body.configurar2fa).toBe(false);
      expect((await http().get('/auth/me').set('Authorization', bearer(res.body.accessToken))).status).toBe(200);
    });
  });

  describe('enrollment', () => {
    it('returns an otpauth URI and stores the secret encrypted', async () => {
      const user = await createUser(ctx.prisma);
      await grantRole(ctx.prisma, user.id, 'administrador');
      const { body } = await login(user.usuario, user.password);

      const setup = await http().post('/auth/2fa/setup').set('Authorization', bearer(body.accessToken));
      expect(setup.status).toBe(200);
      expect(setup.body.otpauthUri).toMatch(/^otpauth:\/\/totp\/RutaVital:/);
      expect(setup.body.otpauthUri).toContain(`secret=${setup.body.secret}`);

      const row = await ctx.prisma.usuario.findUniqueOrThrow({ where: { id: user.id } });
      expect(row.totpActivo).toBe(false);
      expect(row.totpSecretCifrado).toMatch(/^v1\./);
      expect(row.totpSecretCifrado).not.toContain(setup.body.secret);
    });

    it('rejects a wrong confirmation code and keeps 2FA inactive', async () => {
      const user = await createUser(ctx.prisma);
      await grantRole(ctx.prisma, user.id, 'administrador');
      const { body } = await login(user.usuario, user.password);
      await http().post('/auth/2fa/setup').set('Authorization', bearer(body.accessToken));

      const res = await http()
        .post('/auth/2fa/confirm')
        .set('Authorization', bearer(body.accessToken))
        .send({ codigo: '000000' });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('Código de verificación incorrecto.');
      expect((await ctx.prisma.usuario.findUniqueOrThrow({ where: { id: user.id } })).totpActivo).toBe(false);
    });

    it('activating 2FA closes the current sessions and is audited', async () => {
      const user = await createUser(ctx.prisma);
      await grantRole(ctx.prisma, user.id, 'administrador');
      const { body } = await login(user.usuario, user.password);
      const setup = await http().post('/auth/2fa/setup').set('Authorization', bearer(body.accessToken));
      await http()
        .post('/auth/2fa/confirm')
        .set('Authorization', bearer(body.accessToken))
        .send({ codigo: await generate({ secret: setup.body.secret }) });

      expect((await http().post('/auth/2fa/setup').set('Authorization', bearer(body.accessToken))).status).toBe(401);
      const audit = await ctx.prisma.auditoria.findMany({ where: { usuarioId: user.id } });
      expect(audit.some((a) => a.accion === 'editar' && (a.detalle as { cambio?: string })?.cambio === '2fa_activado')).toBe(
        true,
      );
      expect(audit.some((a) => a.accion === 'revocacion')).toBe(true);
    });
  });

  describe('login with 2FA', () => {
    it('asks for the code instead of opening a session', async () => {
      const { user } = await enrolledUser();
      const res = await login(user.usuario, user.password);

      expect(res.status).toBe(200);
      expect(res.body.requiere2fa).toBe(true);
      expect(typeof res.body.desafio).toBe('string');
      expect(res.body.accessToken).toBeUndefined();
      expect(res.headers['set-cookie']).toBeUndefined();
      expect(await ctx.prisma.sesion.count({ where: { usuarioId: user.id, revocada: false } })).toBe(0);
    });

    it('opens the session with a valid code', async () => {
      const { user, secret } = await enrolledUser();
      const { body } = await login(user.usuario, user.password);

      const res = await http().post('/auth/login/2fa').send({ desafio: body.desafio, codigo: await nextCode(secret) });
      expect(res.status).toBe(200);
      expect(res.body.configurar2fa).toBe(false);
      refreshCookie(res.headers['set-cookie']);
      expect((await http().get('/auth/me').set('Authorization', bearer(res.body.accessToken))).status).toBe(200);
    });

    it('rejects a code that was already used (replay)', async () => {
      const { user, secret } = await enrolledUser();
      const code = await nextCode(secret);

      const first = await login(user.usuario, user.password);
      expect((await http().post('/auth/login/2fa').send({ desafio: first.body.desafio, codigo: code })).status).toBe(200);

      const second = await login(user.usuario, user.password);
      const replay = await http().post('/auth/login/2fa').send({ desafio: second.body.desafio, codigo: code });
      expect(replay.status).toBe(401);
    });

    it('counts wrong codes toward the 5-attempt lockout', async () => {
      const { user, secret } = await enrolledUser();
      const { body } = await login(user.usuario, user.password);
      for (let i = 0; i < 5; i++) {
        const r = await http().post('/auth/login/2fa').send({ desafio: body.desafio, codigo: '000000' });
        expect(r.status).toBe(401);
      }
      const locked = await http().post('/auth/login/2fa').send({ desafio: body.desafio, codigo: await nextCode(secret) });
      expect(locked.status).toBe(401);
      const row = await ctx.prisma.usuario.findUniqueOrThrow({ where: { id: user.id } });
      expect(row.bloqueadoHasta!.getTime()).toBeGreaterThan(Date.now());
    });

    it('does not accept the challenge as an access token, nor an access token as a challenge', async () => {
      const { user, secret } = await enrolledUser();
      const challenge = await login(user.usuario, user.password);
      expect((await http().get('/auth/me').set('Authorization', bearer(challenge.body.desafio))).status).toBe(401);

      const session = await http()
        .post('/auth/login/2fa')
        .send({ desafio: challenge.body.desafio, codigo: await nextCode(secret) });
      const misuse = await http()
        .post('/auth/login/2fa')
        .send({ desafio: session.body.accessToken, codigo: await nextCode(secret) });
      expect(misuse.status).toBe(401);
    });

    it('rejects a challenge issued before the sessions were revoked', async () => {
      const { user, secret } = await enrolledUser();
      const { body } = await login(user.usuario, user.password);
      await ctx.prisma.usuario.update({ where: { id: user.id }, data: { versionSesion: { increment: 1 } } });
      await ctx.redis.del(`rv:usuario:${user.id}:ver`);

      const res = await http().post('/auth/login/2fa').send({ desafio: body.desafio, codigo: await nextCode(secret) });
      expect(res.status).toBe(401);
    });
  });
});
