import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    // `next/server` has no ESM entry Node can load directly, so let Vite process it.
    server: { deps: { inline: ['next'] } },
    // Database tests start an in-memory MongoDB (first run downloads the binary).
    testTimeout: 30_000,
    hookTimeout: 120_000,
    // One in-memory server per file; files run in separate workers.
    pool: 'forks',
  },
});
