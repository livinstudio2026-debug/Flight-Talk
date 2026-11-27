import { describe, expect, it } from 'vitest';
import { MAX_OUTBOX, outboxKey, readOutbox, toOutboxItems, writeOutbox } from '../../src/lib/outbox.js';

function fakeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
    has: (k) => data.has(k),
  };
}

const text = (clientId, extra = {}) => ({
  clientId,
  type: 'TEXT',
  body: `hello ${clientId}`,
  mentions: [],
  replyTo: null,
  createdAt: '2030-01-01T00:00:00Z',
  localAt: 1,
  ...extra,
});

describe('outbox (queued text saved in the browser)', () => {
  it('keys are per user and per room', () => {
    expect(outboxKey('u1', 'r1')).not.toBe(outboxKey('u1', 'r2'));
    expect(outboxKey('u1', 'r1')).not.toBe(outboxKey('u2', 'r1'));
  });

  it('saves only text messages (voice and photos are too big)', () => {
    const items = toOutboxItems([text('a'), text('b', { type: 'VOICE' }), text('c', { type: 'IMAGE' })]);
    expect(items.map((i) => i.clientId)).toEqual(['a']);
  });

  it('keeps at most MAX_OUTBOX messages (the newest)', () => {
    const many = Array.from({ length: MAX_OUTBOX + 5 }, (_, i) => text(`m${i}`));
    const items = toOutboxItems(many);
    expect(items).toHaveLength(MAX_OUTBOX);
    expect(items.at(-1).clientId).toBe(`m${MAX_OUTBOX + 4}`);
  });

  it('round-trips through storage and removes the key when empty', () => {
    const storage = fakeStorage();
    const key = outboxKey('u1', 'r1');
    writeOutbox(storage, key, toOutboxItems([text('a')]));
    expect(readOutbox(storage, key)).toHaveLength(1);
    writeOutbox(storage, key, []);
    expect(storage.has(key)).toBe(false);
  });

  it('survives corrupt or hostile storage content', () => {
    const key = outboxKey('u1', 'r1');
    expect(readOutbox(fakeStorage({ [key]: '{not json' }), key)).toEqual([]);
    expect(readOutbox(fakeStorage({ [key]: '{"a":1}' }), key)).toEqual([]);
    expect(readOutbox(fakeStorage({ [key]: '[1,null,{"clientId":5},{"clientId":"ok","body":"x"}]' }), key)).toHaveLength(1);
  });

  it('never throws when storage is blocked', () => {
    const blocked = {
      getItem() {
        throw new Error('SecurityError');
      },
      setItem() {
        throw new Error('QuotaExceededError');
      },
      removeItem() {
        throw new Error('SecurityError');
      },
    };
    expect(readOutbox(blocked, 'k')).toEqual([]);
    expect(() => writeOutbox(blocked, 'k', [{ clientId: 'a', body: 'x' }])).not.toThrow();
  });
});
