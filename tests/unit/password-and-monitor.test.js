import { describe, expect, it } from 'vitest';
import { generateTemporaryPassword, passwordSchema } from '../../src/lib/password.js';
import { describeDeparture, isDelayed, minutesToDeparture } from '../../src/lib/monitor.js';
import { hasTag, resolveMentions } from '../../src/lib/mentions.js';

describe('password policy', () => {
  it.each([
    ['short1A', false],
    ['alllowercase1', false],
    ['ALLUPPERCASE1', false],
    ['NoDigitsHere', false],
    ['GoodPass1', true],
  ])('%s -> valid: %s', (value, valid) => {
    expect(passwordSchema.safeParse(value).success).toBe(valid);
  });

  it('rejects passwords over bcrypt\'s 72-byte limit', () => {
    expect(passwordSchema.safeParse(`Aa1${'x'.repeat(80)}`).success).toBe(false);
  });

  it('generated temporary passwords always satisfy the policy and differ', () => {
    const seen = new Set();
    for (let i = 0; i < 200; i += 1) {
      const pw = generateTemporaryPassword();
      expect(passwordSchema.safeParse(pw).success).toBe(true);
      seen.add(pw);
    }
    expect(seen.size).toBeGreaterThan(190);
  });
});

describe('monitor: delay rule', () => {
  const now = Date.UTC(2030, 0, 1, 10, 0, 0);
  const at = (minutes) => new Date(now + minutes * 60_000);

  it('is not delayed when departure is still far away', () => {
    expect(isDelayed({ scheduledDeparture: at(120), done: 0, total: 8 }, now)).toBe(false);
  });
  it('is delayed inside the window with less than 75% done', () => {
    expect(isDelayed({ scheduledDeparture: at(30), done: 4, total: 8 }, now)).toBe(true);
  });
  it('is fine inside the window once 75% or more is done', () => {
    expect(isDelayed({ scheduledDeparture: at(30), done: 6, total: 8 }, now)).toBe(false);
  });
  it('is never delayed when everything is done, or there is no checklist', () => {
    expect(isDelayed({ scheduledDeparture: at(-30), done: 8, total: 8 }, now)).toBe(false);
    expect(isDelayed({ scheduledDeparture: at(-30), done: 0, total: 0 }, now)).toBe(false);
  });
  it('a flight past its departure time with under 75% done is delayed', () => {
    expect(isDelayed({ scheduledDeparture: at(-10), done: 5, total: 8 }, now)).toBe(true);
  });
  it('describes departures in words', () => {
    expect(minutesToDeparture(at(45), now)).toBe(45);
    expect(describeDeparture(45)).toBe('Departs in 45 min');
    expect(describeDeparture(-5)).toBe('Overdue by 5 min');
    expect(describeDeparture(0)).toBe('Departing now');
    expect(describeDeparture(130)).toBe('Departs in 2 h 10 min');
  });
});

describe('@mentions', () => {
  const members = [
    { userId: 'a', name: 'Bala' },
    { userId: 'b', name: 'Balaji' },
  ];
  it('matches whole tags only ("@Bala" is not inside "@Balaji")', () => {
    expect(hasTag('hi @Balaji', 'Bala')).toBe(false);
    expect(hasTag('hi @bala!', 'Bala')).toBe(true);
  });
  it('keeps only real members whose tag is really in the text, never yourself', () => {
    const out = resolveMentions({
      body: 'hey @Bala',
      requested: ['a', 'b', 'zzz', 'me'],
      members: [...members, { userId: 'me', name: 'Me' }],
      selfId: 'me',
    });
    expect(out).toEqual([{ userId: 'a', name: 'Bala' }]);
  });
});
