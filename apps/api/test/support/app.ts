import { Test } from '@nestjs/testing';
import type { INestApplication, Type } from '@nestjs/common';
import pg from 'pg';
import argon2 from 'argon2';
import { generate, generateSecret } from 'otplib';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { Redis } from 'ioredis';
import { seedAccess } from '../../src/access/seed-access.js';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { SecretBox } from '../../src/auth/secret-box.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';
import { REDIS } from '../../src/redis/redis.module.js';

export interface TestContext {
  app: INestApplication;
  prisma: PrismaService;
  redis: Redis;
}

export async function createTestApp(opts: { controllers?: Type[] } = {}): Promise<TestContext> {
  if (process.env.REDIS_URL !== process.env.TEST_REDIS_URL) {
    throw new Error('e2e tests must run against TEST_REDIS_URL');
  }
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
    controllers: opts.controllers ?? [],
  }).compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  const redis = app.get<Redis>(REDIS);
  await redis.flushdb();
  const prisma = app.get(PrismaService);
  await seedAccess(prisma);
  await seedTestCatalogs(prisma);
  return { app, prisma, redis };
}

export const TEST_MUNICIPIO = '91001';
export const TEST_EPS = 'EPS001';

/** Minimal catalog rows the e2e tests rely on (the real ones come from official files). */
async function seedTestCatalogs(prisma: PrismaService): Promise<void> {
  const vigenteDesde = new Date('2026-01-01T00:00:00Z');
  await prisma.catalogoTipoDocumento.createMany({
    data: [
      { codigo: 'CC', nombre: 'Cédula de ciudadanía', vigenteDesde },
      { codigo: 'TI', nombre: 'Tarjeta de identidad', vigenteDesde },
      { codigo: 'RC', nombre: 'Registro civil', vigenteDesde },
    ],
    skipDuplicates: true,
  });
  // Also present, identical, in test/fixtures/catalogos/divipola-*.csv.
  await prisma.catalogoDivipola.createMany({
    data: [{ codigo: TEST_MUNICIPIO, nombre: 'Leticia', departamentoCodigo: '91', departamentoNombre: 'Amazonas', vigenteDesde }],
    skipDuplicates: true,
  });
  await prisma.catalogoEps.createMany({
    data: [{ codigo: TEST_EPS, nombre: 'EPS de pruebas', vigenteDesde }],
    skipDuplicates: true,
  });
}

/** Creates a sede of the test institution. */
export async function createSede(prisma: PrismaService, opts: { activa?: boolean } = {}): Promise<string> {
  const tag = crypto.randomUUID().slice(0, 8);
  const institucion = await prisma.institucion.upsert({
    where: { nit: '900000000-0' },
    update: {},
    create: { nit: '900000000-0', razonSocial: 'IPS de pruebas', codigoPrestadorReps: 'TEST-IPS' },
  });
  const sede = await prisma.sede.create({
    data: {
      institucionId: institucion.id,
      nombre: `Sede ${tag}`,
      codigoHabilitacionReps: `TEST-${tag}`,
      municipioDivipola: TEST_MUNICIPIO,
      activa: opts.activa ?? true,
    },
  });
  return sede.id;
}

/** Assigns a seeded role to the user in the given sede (a fresh one by default); returns the sede id. */
export async function grantRole(
  prisma: PrismaService,
  usuarioId: string,
  rolCodigo: string,
  sedeId?: string,
): Promise<string> {
  const sede = sedeId ?? (await createSede(prisma));
  const rol = await prisma.rol.findUniqueOrThrow({ where: { codigo: rolCodigo } });
  await prisma.usuarioRolSede.create({ data: { usuarioId, rolId: rol.id, sedeId: sede } });
  return sede;
}

/** Runs SQL as the database owner (migrations role), never as the API role. */
export async function asOwner<T = unknown>(sql: string, params: unknown[] = []): Promise<T[]> {
  const url = process.env.TEST_DATABASE_MIGRATION_URL;
  if (!url) throw new Error('TEST_DATABASE_MIGRATION_URL is not set');
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return (await client.query(sql, params)).rows as T[];
  } finally {
    await client.end();
  }
}

let counter = 0;

export async function createUser(
  prisma: PrismaService,
  opts: { password?: string; debeCambiarContrasena?: boolean; activo?: boolean } = {},
) {
  counter += 1;
  const usuario = `u${Date.now().toString(36)}${counter}`;
  const password = opts.password ?? 'Clave-Segura-2026!';
  const user = await prisma.usuario.create({
    data: {
      usuario,
      email: `${usuario}@test.local`,
      nombres: 'Test',
      apellidos: 'User',
      passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
      debeCambiarContrasena: opts.debeCambiarContrasena ?? false,
      activo: opts.activo ?? true,
    },
  });
  return { ...user, password };
}

/** Extracts the refresh cookie ("name=value") from a Set-Cookie header. */
export function refreshCookie(setCookie: string | string[] | undefined): string {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const raw = list.find((c) => c.startsWith('rv_refresh='));
  if (!raw) throw new Error('rv_refresh cookie not set');
  return raw.split(';')[0];
}

/**
 * Logs in a user who already has 2FA enrolled (seeded directly) and returns
 * request headers for the given sede.
 */
export async function loginWithMfa(
  ctx: TestContext,
  user: { id: string; usuario: string; password: string },
  sedeId: string,
): Promise<Record<string, string>> {
  const secret = generateSecret();
  await ctx.prisma.usuario.update({
    where: { id: user.id },
    data: { totpActivo: true, totpSecretCifrado: new SecretBox(process.env.TOTP_ENCRYPTION_KEY).seal(secret) },
  });
  const http = request(ctx.app.getHttpServer() as App);
  const challenge = await http.post('/auth/login').send({ usuario: user.usuario, password: user.password });
  const codigo = await generate({ secret });
  const session = await request(ctx.app.getHttpServer() as App)
    .post('/auth/login/2fa')
    .send({ desafio: challenge.body.desafio, codigo });
  if (session.status !== 200) throw new Error(`2FA login failed: ${JSON.stringify(session.body)}`);
  return { Authorization: `Bearer ${session.body.accessToken as string}`, 'x-sede-id': sedeId };
}

/** An administrador (2FA enrolled) in a fresh sede. */
export async function adminSession(ctx: TestContext) {
  const admin = await createUser(ctx.prisma);
  const sedeId = await grantRole(ctx.prisma, admin.id, 'administrador');
  return { admin, sedeId, headers: await loginWithMfa(ctx, admin, sedeId) };
}
