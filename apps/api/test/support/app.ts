import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import argon2 from 'argon2';
import type { Redis } from 'ioredis';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';
import { REDIS } from '../../src/redis/redis.module.js';

export interface TestContext {
  app: INestApplication;
  prisma: PrismaService;
  redis: Redis;
}

export async function createTestApp(): Promise<TestContext> {
  if (process.env.REDIS_URL !== process.env.TEST_REDIS_URL) {
    throw new Error('e2e tests must run against TEST_REDIS_URL');
  }
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  const redis = app.get<Redis>(REDIS);
  await redis.flushdb();
  return { app, prisma: app.get(PrismaService), redis };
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
