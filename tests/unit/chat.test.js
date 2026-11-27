import { describe, expect, it } from 'vitest';
import {
  isNetworkError,
  markFailed,
  markQueued,
  queuedMessages,
  removeLocal,
  sortMessages,
  upsertLocal,
  upsertMessage,
} from '../../src/lib/chat.js';

const sender = { id: 'u1', name: 'Arun' };
const local = (clientId, localAt, extra = {}) => ({
  id: null,
  clientId,
  status: 'sending',
  type: 'TEXT',
  body: clientId,
  sender,
  localAt,
  ...extra,
});
const server = (id, clientId) => ({ id, clientId, type: 'TEXT', body: 'x', sender, createdAt: '2030-01-01T00:00:00Z' });

describe('message list', () => {
  it('sorts confirmed messages by id, with unsent ones at the bottom in typing order', () => {
    const list = sortMessages([local('b', 20), server('0002'), local('a', 10), server('0001')]);
    expect(list.map((m) => m.id ?? m.clientId)).toEqual(['0001', '0002', 'a', 'b']);
  });

  it('a server message replaces the local copy with the same clientId (no duplicate)', () => {
    let list = upsertLocal([], local('c1', 1));
    list = upsertMessage(list, server('0001', 'c1'));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: '0001', status: 'sent' });
  });

  it('receiving the same server message twice leaves one', () => {
    let list = upsertMessage([], server('0001', 'c1'));
    list = upsertMessage(list, server('0001', 'c1'));
    expect(list).toHaveLength(1);
  });

  it('removeLocal only removes unsent copies', () => {
    const list = [server('0001', 'c1'), local('c2', 1)];
    expect(removeLocal(list, 'c1')).toHaveLength(2);
    expect(removeLocal(list, 'c2')).toHaveLength(1);
  });
});

describe('offline queue helpers', () => {
  it('a fetch failure (no HTTP status) is a network error; a server answer is not', () => {
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkError(Object.assign(new Error('Room is archived'), { status: 409 }))).toBe(false);
    expect(isNetworkError(Object.assign(new Error('Too many'), { status: 429 }))).toBe(false);
  });

  it('markQueued keeps the message and clears any error', () => {
    const list = markQueued([local('c1', 1, { status: 'failed', error: 'boom' })], 'c1');
    expect(list[0]).toMatchObject({ status: 'queued', error: undefined });
  });

  it('markQueued never touches a confirmed message', () => {
    const list = markQueued([server('0001', 'c1')], 'c1');
    expect(list[0].status).toBeUndefined();
  });

  it('markFailed and markQueued are different states', () => {
    expect(markFailed([local('c1', 1)], 'c1', 'no')[0].status).toBe('failed');
    expect(markQueued([local('c1', 1)], 'c1')[0].status).toBe('queued');
  });

  it('queuedMessages returns only queued ones, oldest first', () => {
    const list = [
      local('late', 30, { status: 'queued' }),
      local('sent-now', 5),
      local('early', 10, { status: 'queued' }),
      local('bad', 1, { status: 'failed' }),
    ];
    expect(queuedMessages(list).map((m) => m.clientId)).toEqual(['early', 'late']);
  });
});
