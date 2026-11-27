'use client';

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { apiJson } from '@/lib/apiClient';
import { firstConfirmedId, keyOf, lastConfirmedId } from '@/lib/chat';
import { dayKey, dayLabel } from '@/lib/format';
import { useRoomMessages } from '@/hooks/useRoomMessages';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import MessageBubble from './MessageBubble';
import MessageInput from './MessageInput';

const NEAR_BOTTOM_PX = 80;
const READ_DELAY_MS = 300;

/**
 * The message feed + input for one room.
 *  - scrolls to the newest message when you are at the bottom (or you just sent one); otherwise
 *    shows a "New messages" button instead of yanking you away from what you are reading
 *  - older messages load when you scroll to the top (or press "Load earlier messages")
 *  - marks the room read while it is open, the tab is visible and you are at the bottom
 */
export default function ChatPanel({ roomId, readOnly, reloadKey, members = [] }) {
  const { user } = useAuth();
  const feedRef = useRef(null);
  const atBottomRef = useRef(true);
  const [atBottom, setAtBottom] = useState(true);
  const [unseen, setUnseen] = useState(0);
  const [visible, setVisible] = useState(true);
  const lastShown = useRef({ firstId: null, lastKey: null, scrollHeight: 0 });
  const reportedRead = useRef(null);
  const [replyingTo, setReplyingTo] = useState(null); // { messageId, senderName, type, preview }

  const onIncoming = useCallback((fresh) => {
    // Called from an event handler (not during render), so reading the ref is fine.
    if (!atBottomRef.current) setUnseen((n) => n + fresh.length);
  }, []);

  const online = useOnlineStatus();
  const chat = useRoomMessages(roomId, { reloadKey, onIncoming });
  const { messages } = chat;

  // ---- replying ----------------------------------------------------------------------------------
  const startReply = useCallback((message) => {
    setReplyingTo({
      messageId: message.id,
      senderName: message.sender.name,
      type: message.type,
      preview: message.type === 'TEXT' ? message.body.replace(/\s+/g, ' ').trim().slice(0, 120) : '',
    });
  }, []);

  // Sending anything (text, voice, photo) uses the chosen reply once, then clears it.
  const withReply = (fn) => (...args) => {
    const reply = replyingTo;
    setReplyingTo(null);
    return fn(...args, reply);
  };
  const sendText = withReply((body, mentions, reply) => chat.send(body, mentions, undefined, reply));
  const sendVoice = withReply((recording, reply) => chat.sendVoice(recording, undefined, reply));
  const sendImage = withReply((photo, reply) => chat.sendImage(photo, undefined, reply));

  // Click on a quote: scroll to the original if it is loaded, and flash it briefly.
  const jumpTo = useCallback((messageId) => {
    const el = feedRef.current?.querySelector(`#msg-${messageId}`);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.add('bg-amber-100', 'rounded-md');
    setTimeout(() => el.classList.remove('bg-amber-100', 'rounded-md'), 1400);
  }, []);

  // ---- scrolling -------------------------------------------------------------------------------
  useLayoutEffect(() => {
    const el = feedRef.current;
    if (!el || messages.length === 0) return;
    const prev = lastShown.current;
    const firstId = firstConfirmedId(messages);
    const lastKey = keyOf(messages[messages.length - 1]);

    if (prev.lastKey === null) {
      el.scrollTop = el.scrollHeight; // first paint: start at the newest message
    } else if (firstId && prev.firstId && firstId < prev.firstId) {
      el.scrollTop += el.scrollHeight - prev.scrollHeight; // older page added above: hold position
    } else if (lastKey !== prev.lastKey) {
      const index = messages.findIndex((m) => keyOf(m) === prev.lastKey);
      const added = index >= 0 ? messages.slice(index + 1) : messages;
      const mine = added.some((m) => m.sender.id === user.id);
      if (mine || atBottomRef.current) el.scrollTop = el.scrollHeight;
    }
    lastShown.current = { firstId, lastKey, scrollHeight: el.scrollHeight };
  }, [messages, user.id]);

  function onScroll() {
    const el = feedRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
    atBottomRef.current = near;
    setAtBottom(near);
    if (near) setUnseen(0);
    if (el.scrollTop < NEAR_BOTTOM_PX) chat.loadOlder();
  }

  function jumpToNewest() {
    const el = feedRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    setUnseen(0);
  }

  // ---- read tracking ---------------------------------------------------------------------------
  useEffect(() => {
    const onChange = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);

  const newestId = lastConfirmedId(messages);
  useEffect(() => {
    if (!newestId || !atBottom || !visible || reportedRead.current === newestId) return undefined;
    const timer = setTimeout(() => {
      reportedRead.current = newestId;
      apiJson(`/api/rooms/${roomId}/read`, {
        method: 'POST',
        json: { lastMessageId: newestId },
      }).catch(() => {
        reportedRead.current = null; // try again on the next change
      });
    }, READ_DELAY_MS);
    return () => clearTimeout(timer);
  }, [roomId, newestId, atBottom, visible]);

  // ---- render ----------------------------------------------------------------------------------
  return (
    <div className="flex h-[72dvh] max-h-[760px] min-h-[420px] flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_18px_40px_-28px_rgba(7,13,26,0.5)]">
      <div className="ft-chat-head">
        <h2 className="text-2xl font-semibold leading-none" style={{ fontFamily: 'var(--font-ft-display)' }}>
          Flight chat
        </h2>
        <span className="inline-flex items-center gap-1.5 text-xs text-slate-300">
          <span aria-hidden="true" className="ft-pulse h-2 w-2 rounded-full bg-emerald-400 text-emerald-400/60" />
          {members.length > 0 ? `${members.length + 1} in room` : 'Live'}
        </span>
      </div>
      <div className="relative min-h-0 flex-1">
        <div
          ref={feedRef}
          data-testid="chat-feed"
          role="log"
          aria-live="polite"
          aria-label="Flight chat"
          onScroll={onScroll}
          className="ft-feed h-full space-y-3 overflow-y-auto px-3 py-3 sm:px-4"
        >
          {chat.hasMore && (
            <div className="text-center">
              <button
                type="button"
                onClick={chat.loadOlder}
                disabled={chat.loadingOlder}
                className="rounded-full border border-slate-300 bg-white px-3.5 py-1 text-xs font-semibold text-slate-600 shadow-sm transition hover:border-amber-400 hover:bg-amber-50 disabled:opacity-60"
              >
                {chat.loadingOlder ? 'Loading…' : 'Load earlier messages'}
              </button>
            </div>
          )}

          {chat.status === 'loading' && (
            <div className="space-y-3 py-2" role="status">
              <span className="sr-only">Loading messages…</span>
              <div aria-hidden="true" className="ft-skel h-10 w-2/3" />
              <div aria-hidden="true" className="ft-skel ml-auto h-10 w-1/2" />
              <div aria-hidden="true" className="ft-skel h-10 w-3/5" />
            </div>
          )}
          {chat.status === 'error' && (
            <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
              Could not load messages: {chat.error}
            </p>
          )}
          {chat.status === 'ready' && messages.length === 0 && (
            <div data-testid="chat-empty" className="flex flex-col items-center gap-2 py-10 text-center">
              <span aria-hidden="true" className="grid h-12 w-12 place-items-center rounded-2xl bg-slate-900 text-xl text-amber-300">💬</span>
              <p className="max-w-xs text-sm text-slate-600">No messages yet. Send the first update for this flight.</p>
            </div>
          )}

          {messages.map((message, index) => {
            const showDay =
              index === 0 || dayKey(message.createdAt) !== dayKey(messages[index - 1].createdAt);
            return (
              <Fragment key={keyOf(message)}>
                {showDay && (
                  <div className="py-1 text-center">
                    <span className="rounded-full bg-white/90 px-3 py-0.5 text-xs font-semibold text-slate-500 shadow-sm ring-1 ring-slate-200">
                      {dayLabel(message.createdAt)}
                    </span>
                  </div>
                )}
                <MessageBubble
                  message={message}
                  own={message.sender.id === user.id}
                  meId={user.id}
                  onRetry={chat.retry}
                  onDiscard={chat.discard}
                  onReply={readOnly ? undefined : startReply}
                  onJumpTo={jumpTo}
                />
              </Fragment>
            );
          })}
        </div>

        {unseen > 0 && (
          <button
            type="button"
            data-testid="new-messages"
            onClick={jumpToNewest}
            className="ft-rise absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-[#101a2c] px-4 py-2 text-sm font-semibold text-amber-300 shadow-xl transition hover:bg-[#1c2b46] active:scale-95"
          >
            {unseen} new {unseen === 1 ? 'message' : 'messages'} ↓
          </button>
        )}
      </div>

      {(!online || chat.queuedCount > 0) && !readOnly && (
        <p
          role="status"
          data-testid="offline-banner"
          className="border-t border-amber-200 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900"
        >
          {online
            ? `Sending ${chat.queuedCount} waiting ${chat.queuedCount === 1 ? 'message' : 'messages'}…`
            : `You are offline. ${
                chat.queuedCount > 0
                  ? `${chat.queuedCount} ${chat.queuedCount === 1 ? 'message is' : 'messages are'} waiting and will be sent`
                  : 'Messages you send will wait and be sent'
              } automatically when the signal returns.`}
        </p>
      )}

      <MessageInput
        disabled={readOnly}
        members={members.filter((m) => m.userId !== user.id)}
        replyingTo={replyingTo}
        onCancelReply={() => setReplyingTo(null)}
        onSend={sendText}
        onSendVoice={sendVoice}
        onSendImage={sendImage}
      />
    </div>
  );
}
