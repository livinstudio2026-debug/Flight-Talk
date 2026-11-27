import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('../../scripts/seed.js', import.meta.url));

describe('seed script safety', () => {
  it('refuses to run when NODE_ENV=production (before touching any database)', () => {
    const run = spawnSync(process.execPath, [script], {
      env: { ...process.env, NODE_ENV: 'production', MONGODB_URI: 'mongodb://127.0.0.1:1/never-used' },
      encoding: 'utf8',
      timeout: 20_000,
    });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('Refusing to seed');
  });
});
