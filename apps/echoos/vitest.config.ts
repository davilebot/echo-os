import path from 'node:path';
import { defineConfig } from 'vitest/config';

/*
 * Testes contra um Postgres de verdade. O `globalSetup` monta uma base fictícia
 * (a mesma da demonstração) num banco modelo; cada arquivo de teste recebe uma
 * cópia limpa desse modelo, então um teste nunca enxerga o que outro arquivo gravou.
 */
export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      'server-only': path.resolve(__dirname, 'tests/support/empty.ts'),
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    globalSetup: ['tests/support/global-setup.ts'],
    setupFiles: ['tests/support/per-file.ts'],
    pool: 'forks',
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
