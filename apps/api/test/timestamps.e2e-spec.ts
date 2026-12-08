import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createTestApp, createUser, type TestContext } from './support/app.js';

/**
 * Regression: the database must store the real instant, whatever the server
 * timezone is (docker-compose runs PostgreSQL in America/Bogota).
 */
describe('stored timestamps are true instants', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('auditoria.fecha matches the database clock', async () => {
    const user = await createUser(ctx.prisma);
    await request(ctx.app.getHttpServer() as App)
      .post('/auth/login')
      .send({ usuario: user.usuario, password: user.password });

    const [row] = await ctx.prisma.$queryRaw<{ skew: number }[]>`
      SELECT abs(extract(epoch FROM (max(fecha) - now())))::float AS skew
      FROM auditoria WHERE usuario_id = ${user.id}::uuid`;
    expect(row.skew).toBeLessThan(5);
  });

  it('a 15-minute lockout is 15 minutes in the database', async () => {
    const user = await createUser(ctx.prisma);
    const http = request(ctx.app.getHttpServer() as App);
    for (let i = 0; i < 5; i++) {
      await http.post('/auth/login').send({ usuario: user.usuario, password: 'Otra-Clave-Mala-1' });
    }

    const [row] = await ctx.prisma.$queryRaw<{ minutes: number }[]>`
      SELECT (extract(epoch FROM (bloqueado_hasta - now())) / 60)::float AS minutes
      FROM usuario WHERE id = ${user.id}::uuid`;
    expect(row.minutes).toBeGreaterThan(14);
    expect(row.minutes).toBeLessThanOrEqual(15);
  });

  it('reads instants written by SQL correctly', async () => {
    const user = await createUser(ctx.prisma);
    await ctx.prisma.$executeRaw`UPDATE usuario SET bloqueado_hasta = now() + interval '1 hour' WHERE id = ${user.id}::uuid`;

    const res = await request(ctx.app.getHttpServer() as App)
      .post('/auth/login')
      .send({ usuario: user.usuario, password: user.password });
    expect(res.status).toBe(401);
  });
});
