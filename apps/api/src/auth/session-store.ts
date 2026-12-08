import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { REDIS } from '../redis/redis.module.js';
import { ACCESS_TOKEN_TTL, INACTIVITY_TIMEOUT } from './auth.constants.js';

/**
 * Fast session state in Redis, checked on every request:
 * - user session version: bumping it invalidates every access token at once;
 * - revoked session ids: kept for the access-token lifetime;
 * - activity window: expires after 60 minutes without authenticated requests.
 */
@Injectable()
export class SessionStore {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  private versionKey = (usuarioId: string) => `rv:usuario:${usuarioId}:ver`;
  private revokedKey = (sesionId: string) => `rv:sesion:${sesionId}:revocada`;
  private activeKey = (sesionId: string) => `rv:sesion:${sesionId}:activa`;

  async getVersion(usuarioId: string): Promise<number | null> {
    const value = await this.redis.get(this.versionKey(usuarioId));
    return value === null ? null : Number(value);
  }

  async setVersion(usuarioId: string, version: number): Promise<void> {
    await this.redis.set(this.versionKey(usuarioId), String(version));
  }

  async revoke(sesionIds: string[]): Promise<void> {
    if (sesionIds.length === 0) return;
    const pipeline = this.redis.multi();
    for (const id of sesionIds) {
      pipeline.set(this.revokedKey(id), '1', 'EX', ACCESS_TOKEN_TTL);
      pipeline.del(this.activeKey(id));
    }
    await pipeline.exec();
  }

  async isRevoked(sesionId: string): Promise<boolean> {
    return (await this.redis.exists(this.revokedKey(sesionId))) === 1;
  }

  async touch(sesionId: string): Promise<void> {
    await this.redis.set(this.activeKey(sesionId), '1', 'EX', INACTIVITY_TIMEOUT);
  }

  async isActive(sesionId: string): Promise<boolean> {
    return (await this.redis.exists(this.activeKey(sesionId))) === 1;
  }
}
