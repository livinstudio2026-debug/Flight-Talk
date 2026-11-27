'use client';

// Flight Talk - developed by Livinkumar as Leo Web Developer and Tutor

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { apiJson } from '@/lib/apiClient';
import {
  firstConfirmedId,
  hasMessage,
  isNetworkError,
  lastConfirmedId,
  makeClientId,
  markFailed,
  markQueued,
  queuedMessages,
  removeLocal,
  upsertLocal,
  upsertMessage,
} from '@/lib/chat';
import { EVENTS, roomChannel } from '@/lib/pusher/channels';
import { usePusherChannel } from '@/hooks/usePusherChannel';
import { outboxKey, readOutbox, toOutboxItems, writeOutbox } from '@/lib/outbox';

const RETRY_QUEUE_MS = 10_000; // while messages are queued, try again this often (the "online" event can be missed)
const offlineNow = () => typeof navigator !== 'undefined' && navigator.onLine === false;

const PAGE = 30;

const extensionFor = (mimeType = '') => {
  if (mimeType.includes('ogg')) return 'ogg';
  if (mimeType.includes('mp4') || mimeType.includes('m4a')) return 'm4a';
  if (mimeType.includes('mpeg') || mimeType.includes('mp3')) return 'mp3';
  return 'webm';
};
const CATCH_UP_PAGE = 50;
const MAX_CATCH_UP_PAGES = 10;

/**
 * The message list of one room: first page, older pages, live messages, catch-up after a
 * reconnect, and optimistic sending with retry.
 *
 *   const chat = useRoomMessages(roomId, { reloadKey, onIncoming });
 *   chat.messages  chat.status ('loading' | 'ready' | 'error')  chat.error  chat.hasMore
 *   chat.loadOlder()  chat.send(text, mentions)  chat.sendVoice(recording)  chat.sendImage(photo)  chat.retry(message)  chat.discard(message)
 *   chat.queuedCount  chat.flushQueue()
 *
 * No signal (the apron): a message that cannot reach the server is kept as 'queued' ("Offline - will
 * send"), text is also saved in localStorage, and everything is sent in order when the connection
 * returns. The server de-duplicates by clientId, so a message can never be sent twice.
 *
 * `onIncoming(freshMessages)` runs for messages from OTHER people that were not in the list yet
 * (live or caught up); the chat uses it for the "new messages" button.
 * `reloadKey` changing (the Refresh button) re-syncs with the server.
 */
export function useRoomMessages(roomId, { reloadKey = 0, onIncoming } = {}) {
  const { user } = useAuth();
  const [messages, setMessages] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [loadingOlder, setLoadingOlder] = useState(false);

  // Mirrors of state for use inside async callbacks (always the latest value).
  const listRef = useRef([]);
  const hasMoreRef = useRef(false);
  const loadedRef = useRef(false);
  const olderBusyRef = useRef(false);
  const flushRef = useRef(null); // the offline-queue sender (defined further down)
  const restoredRef = useRef(false); // saved outbox has been read back for this room
  const incomingRef = useRef(onIncoming);
  useEffect(() => {
    incomingRef.current = onIncoming;
  });

  const commit = useCallback((update) => {
    listRef.current = update(listRef.current);
    setMessages(listRef.current);
  }, []);

  /** Merge messages that came from the server and report the ones that are new from others. */
  const merge = useCallback(
    (incoming) => {
      const fresh = incoming.filter(
        (m) => !hasMessage(listRef.current, m) && m.sender.id !== user.id,
      );
      commit((list) => incoming.reduce(upsertMessage, list));
      if (fresh.length) incomingRef.current?.(fresh);
    },
    [commit, user.id],
  );

  /** Fetch whatever arrived after the newest message we know. Safe to call any time, any number of times. */
  const catchUp = useCallback(async () => {
    if (!loadedRef.current) return; // the first page is still on its way
    try {
      let after = lastConfirmedId(listRef.current);
      for (let page = 0; page < MAX_CATCH_UP_PAGES; page += 1) {
        const query = after ? `after=${after}&limit=${CATCH_UP_PAGE}` : `limit=${CATCH_UP_PAGE}`;
        const data = await apiJson(`/api/rooms/${roomId}/messages?${query}`);
        if (data.messages.length === 0) break;
        merge(data.messages);
        after = data.messages[data.messages.length - 1].id;
        if (!after || !data.hasMore) break;
      }
    } catch {
      // Offline or access lost: the room page handles access; the next reconnect tries again.
    }
  }, [roomId, merge]);

  // First page.
  useEffect(() => {
    let cancelled = false;
    apiJson(`/api/rooms/${roomId}/messages?limit=${PAGE}`)
      .then((data) => {
        if (cancelled) return;
        // Anything sent or received while this was loading is kept (the merge is idempotent).
        commit((list) => data.messages.reduce(upsertMessage, list));
        hasMoreRef.current = data.hasMore;
        setHasMore(data.hasMore);
        loadedRef.current = true;
        setStatus('ready');
        // Anything sent between that snapshot and the live subscription becoming active.
        catchUp();
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.message);
        setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [roomId, commit, catchUp]);

  // Refresh button.
  useEffect(() => {
    if (reloadKey > 0) catchUp();
  }, [reloadKey, catchUp]);

  usePusherChannel(roomChannel(roomId), {
    handlers: {
      [EVENTS.MESSAGE_NEW]: (event) => {
        if (event?.message?.roomId === roomId) merge([event.message]);
      },
    },
    onSync: () => {
      catchUp(); // first subscription and every reconnect: pick up what was missed
      flushRef.current?.(); // ...and send anything that was waiting for signal
    },
  });

  const loadOlder = useCallback(async () => {
    if (olderBusyRef.current || !hasMoreRef.current) return;
    const before = firstConfirmedId(listRef.current);
    if (!before) return;
    olderBusyRef.current = true;
    setLoadingOlder(true);
    try {
      const data = await apiJson(`/api/rooms/${roomId}/messages?before=${before}&limit=${PAGE}`);
      commit((list) => data.messages.reduce(upsertMessage, list));
      hasMoreRef.current = data.hasMore;
      setHasMore(data.hasMore);
    } catch (err) {
      setError(err.message);
    } finally {
      olderBusyRef.current = false;
      setLoadingOlder(false);
    }
  }, [roomId, commit]);

  const send = useCallback(
    // `mentions` = [{ id, name }] of the people tagged with @name in `body`.
    // `replyTo` = { messageId, senderName, type, preview } of the message being answered (or null).
    async (body, mentions = [], clientId = makeClientId(), replyTo = null) => {
      commit((list) =>
        upsertLocal(list, {
          id: null,
          clientId,
          status: 'sending',
          type: 'TEXT',
          body,
          mentions,
          replyTo,
          sender: { id: user.id, name: user.name, employeeId: user.employeeId, role: user.role },
          createdAt: new Date().toISOString(),
          localAt: Date.now(),
          error: undefined,
        }),
      );
      try {
        if (offlineNow()) throw new TypeError('offline');
        const data = await apiJson(`/api/rooms/${roomId}/messages`, {
          method: 'POST',
          json: {
            body,
            clientId,
            ...(mentions.length ? { mentions: mentions.map((m) => m.id) } : {}),
            ...(replyTo ? { replyTo: replyTo.messageId } : {}),
          },
        });
        commit((list) => upsertMessage(list, data.message));
      } catch (err) {
        // If the live event already confirmed it, markFailed leaves it alone (it only touches local copies).
        commit((list) =>
          isNetworkError(err) ? markQueued(list, clientId) : markFailed(list, clientId, err.message),
        );
      }
    },
    [roomId, user, commit],
  );

  const sendVoice = useCallback(
    async ({ blob, duration, mimeType }, clientId = makeClientId(), replyTo = null) => {
      commit((list) =>
        upsertLocal(list, {
          id: null,
          clientId,
          status: 'sending',
          type: 'VOICE',
          body: '',
          audioDuration: Math.round(duration * 10) / 10,
          localBlob: blob,
          localMime: mimeType,
          replyTo,
          sender: { id: user.id, name: user.name, employeeId: user.employeeId, role: user.role },
          createdAt: new Date().toISOString(),
          localAt: Date.now(),
          error: undefined,
        }),
      );
      try {
        if (offlineNow()) throw new TypeError('offline');
        const form = new FormData();
        form.append('audio', blob, `voice.${extensionFor(mimeType)}`);
        form.append('clientId', clientId);
        form.append('duration', String(duration));
        if (replyTo) form.append('replyTo', replyTo.messageId);
        const data = await apiJson(`/api/rooms/${roomId}/messages/voice`, { method: 'POST', body: form });
        commit((list) => upsertMessage(list, data.message));
      } catch (err) {
        commit((list) =>
          isNetworkError(err) ? markQueued(list, clientId) : markFailed(list, clientId, err.message),
        );
      }
    },
    [roomId, user, commit],
  );

  const sendImage = useCallback(
    async ({ blob, width, height, previewUrl }, clientId = makeClientId(), replyTo = null) => {
      commit((list) =>
        upsertLocal(list, {
          id: null,
          clientId,
          status: 'sending',
          type: 'IMAGE',
          body: '',
          mentions: [],
          imageWidth: width,
          imageHeight: height,
          localBlob: blob,
          previewUrl,
          replyTo,
          sender: { id: user.id, name: user.name, employeeId: user.employeeId, role: user.role },
          createdAt: new Date().toISOString(),
          localAt: Date.now(),
          error: undefined,
        }),
      );
      try {
        if (offlineNow()) throw new TypeError('offline');
        const form = new FormData();
        form.append('image', blob, 'photo.jpg');
        form.append('clientId', clientId);
        if (replyTo) form.append('replyTo', replyTo.messageId);
        const data = await apiJson(`/api/rooms/${roomId}/messages/image`, { method: 'POST', body: form });
        commit((list) => upsertMessage(list, data.message));
      } catch (err) {
        commit((list) =>
          isNetworkError(err) ? markQueued(list, clientId) : markFailed(list, clientId, err.message),
        );
      }
    },
    [roomId, user, commit],
  );

  const retry = useCallback(
    (message) => {
      if (message.type === 'VOICE') {
        return sendVoice(
          { blob: message.localBlob, duration: message.audioDuration, mimeType: message.localMime },
          message.clientId,
          message.replyTo ?? null,
        );
      }
      if (message.type === 'IMAGE') {
        return sendImage(
          {
            blob: message.localBlob,
            width: message.imageWidth,
            height: message.imageHeight,
            previewUrl: message.previewUrl,
          },
          message.clientId,
          message.replyTo ?? null,
        );
      }
      return send(message.body, message.mentions ?? [], message.clientId, message.replyTo ?? null);
    },
    [send, sendVoice, sendImage],
  );
  const discard = useCallback(
    (message) => commit((list) => removeLocal(list, message.clientId)),
    [commit],
  );

  // ---- offline queue ---------------------------------------------------------------------------------
  const retryRef = useRef(retry);
  useEffect(() => {
    retryRef.current = retry;
  });
  const flushingRef = useRef(false);

  /** Sends queued messages one by one, oldest first. Stops at the first one that still cannot get through. */
  const flushQueue = useCallback(async () => {
    if (flushingRef.current || offlineNow() || !loadedRef.current) return;
    flushingRef.current = true;
    try {
      for (const queued of queuedMessages(listRef.current)) {
        await retryRef.current(queued);
        const now = listRef.current.find((m) => m.clientId === queued.clientId && !m.id);
        if (now?.status === 'queued') break; // still no signal
      }
    } finally {
      flushingRef.current = false;
    }
  }, []);

  useEffect(() => {
    flushRef.current = flushQueue;
  }, [flushQueue]);

  const queuedCount = messages.filter((m) => !m.id && m.status === 'queued').length;

  // Connection came back (browser event, or Pusher re-subscribed).
  useEffect(() => {
    window.addEventListener('online', flushQueue);
    return () => window.removeEventListener('online', flushQueue);
  }, [flushQueue]);

  useEffect(() => {
    if (queuedCount === 0) return undefined;
    const timer = setInterval(flushQueue, RETRY_QUEUE_MS);
    return () => clearInterval(timer);
  }, [queuedCount, flushQueue]);

  const storageKey = outboxKey(user.id, roomId);

  // Bring saved text back after the first page loads (runs before the saving effect below).
  useEffect(() => {
    if (status !== 'ready') return;
    let saved = [];
    try {
      saved = readOutbox(window.localStorage, storageKey);
    } catch {
      /* storage blocked */
    }
    restoredRef.current = true;
    if (saved.length === 0) return;
    commit((list) =>
      saved.reduce(
        (acc, item) =>
          acc.some((m) => m.clientId === item.clientId)
            ? acc
            : upsertLocal(acc, {
                id: null,
                clientId: item.clientId,
                status: 'queued',
                type: 'TEXT',
                body: item.body,
                mentions: item.mentions,
                replyTo: item.replyTo,
                sender: { id: user.id, name: user.name, employeeId: user.employeeId, role: user.role },
                createdAt: item.createdAt,
                localAt: item.localAt ?? Date.now(),
              }),
        list,
      ),
    );
    flushQueue();
    // Runs once per room load; later changes are written by the effect above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, storageKey]);

  // Keep queued text in localStorage (so a refresh does not lose it).
  useEffect(() => {
    if (status !== 'ready' || !restoredRef.current) return;
    try {
      writeOutbox(window.localStorage, storageKey, toOutboxItems(queuedMessages(messages)));
    } catch {
      /* storage blocked */
    }
  }, [messages, status, storageKey]);

  return {
    messages,
    status,
    error,
    hasMore,
    loadingOlder,
    loadOlder,
    send,
    sendVoice,
    sendImage,
    retry,
    discard,
    queuedCount,
    flushQueue,
  };
}
