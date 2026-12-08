import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

const rootEnv = resolve(import.meta.dirname, '../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    // Tests read the shared package from source; builds use its compiled dist.
    alias: { '@rutavital/shared': new URL('../../packages/shared/src/index.ts', import.meta.url).pathname },
  },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    globalSetup: ['./test/setup/global-setup.ts'],
    // e2e tests share one database: run files sequentially.
    fileParallelism: false,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? '',
      REDIS_URL: process.env.TEST_REDIS_URL ?? '',
      LOGIN_THROTTLE_LIMIT: '10000',
      S3_BUCKET: process.env.TEST_S3_BUCKET ?? '',
    },
  },
});
