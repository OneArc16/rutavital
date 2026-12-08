import { Test } from '@nestjs/testing';
import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller.js';
import { PrismaService } from '../prisma/prisma.service.js';

async function buildController(queryRaw: () => Promise<unknown>) {
  const moduleRef = await Test.createTestingModule({
    controllers: [HealthController],
    providers: [{ provide: PrismaService, useValue: { $queryRaw: queryRaw } }],
  }).compile();
  return moduleRef.get(HealthController);
}

describe('HealthController', () => {
  it('reports ok when the database answers', async () => {
    const controller = await buildController(vi.fn().mockResolvedValue([{ '?column?': 1 }]));

    await expect(controller.check()).resolves.toEqual({ status: 'ok', database: 'up' });
  });

  it('responds 503 when the database is unreachable', async () => {
    const controller = await buildController(vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));

    await expect(controller.check()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
