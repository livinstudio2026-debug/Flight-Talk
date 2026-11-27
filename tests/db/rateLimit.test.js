import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearDb, startDb, stopDb } from '../helpers/db.js';

let models;
let rl;

beforeAll(async () => {
  models = await startDb();
  rl = await import('../../src/lib/rateLimit.js');
});
afterAll(stopDb);
beforeEach(() => clearDb(models));

describe('rate limiter', () => {
  it('allows up to the limit, then blocks with a Retry-After', async () => {
    const opts = { limit: 3, windowSeconds: 60 };
    const results = [];
    for (let i = 0; i < 5; i += 1) results.push(await rl.consumeRateLimit('k', opts));
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, false, false]);
    expect(results[2].remaining).toBe(0);
    expect(results[3].retryAfterSeconds).toBeGreaterThan(0);
  });

  it('keys are independent', async () => {
    const opts = { limit: 1, windowSeconds: 60 };
    await rl.consumeRateLimit('a', opts);
    expect((await rl.consumeRateLimit('a', opts)).allowed).toBe(false);
    expect((await rl.consumeRateLimit('b', opts)).allowed).toBe(true);
  });

  it('starts a fresh window once the old one has expired', async () => {
    const opts = { limit: 1, windowSeconds: 60 };
    await rl.consumeRateLimit('k', opts);
    await models.RateLimit.updateOne({ key: 'k' }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const again = await rl.consumeRateLimit('k', opts);
    expect(again.allowed).toBe(true);
  });

  it('handles simultaneous first requests without losing a count', async () => {
    const opts = { limit: 100, windowSeconds: 60 };
    await Promise.all(Array.from({ length: 20 }, () => rl.consumeRateLimit('burst', opts)));
    const doc = await models.RateLimit.findOne({ key: 'burst' });
    expect(doc.count).toBe(20);
  });

  it('clearRateLimitPrefix removes only keys that start with the prefix', async () => {
    const opts = { limit: 5, windowSeconds: 60 };
    await rl.consumeRateLimit('login:lock:abc:1.1.1.1', opts);
    await rl.consumeRateLimit('login:lock:abc:2.2.2.2', opts);
    await rl.consumeRateLimit('login:lock:abd:1.1.1.1', opts);
    await rl.clearRateLimitPrefix('login:lock:abc:');
    const keys = (await models.RateLimit.find()).map((d) => d.key);
    expect(keys).toEqual(['login:lock:abd:1.1.1.1']);
  });

  it('clearRateLimitPrefix treats regex characters literally', async () => {
    const opts = { limit: 5, windowSeconds: 60 };
    await rl.consumeRateLimit('login:id:a.b+c:ip', opts);
    await rl.consumeRateLimit('login:id:aXbbc:ip', opts);
    await rl.clearRateLimitPrefix('login:id:a.b+c:');
    expect((await models.RateLimit.find()).map((d) => d.key)).toEqual(['login:id:aXbbc:ip']);
  });

  it('isRateLimited only reports live windows at or over the limit', async () => {
    const opts = { limit: 2, windowSeconds: 60 };
    await rl.consumeRateLimit('k', opts);
    expect(await rl.isRateLimited('k', 2)).toBe(false);
    await rl.consumeRateLimit('k', opts);
    expect(await rl.isRateLimited('k', 2)).toBe(true);
    await models.RateLimit.updateOne({ key: 'k' }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await rl.isRateLimited('k', 2)).toBe(false);
  });
});
