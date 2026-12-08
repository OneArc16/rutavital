import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`. Requires Vite 8, which ships this option.
  resolve: {
    tsconfigPaths: true,
    // Tests read the shared package from source; builds use its compiled dist.
    alias: { '@rutavital/shared': new URL('../../packages/shared/src/index.ts', import.meta.url).pathname },
  },
  test: {
    globals: true,
    root: './',
    include: ['**/*.spec.ts'],
  },
});
