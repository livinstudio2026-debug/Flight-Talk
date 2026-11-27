'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { apiJson } from '@/lib/apiClient';
import { EVENTS, MONITOR_CHANNEL, userChannel } from '@/lib/pusher/channels';
import { usePusherChannel } from '@/hooks/usePusherChannel';
import UnreadBadge from './UnreadBadge';

/**
 * Rooms the person can chat in (staff: their assigned active rooms; managers/supervisors: every
 * active room), each with an unread badge that updates live. The open room never shows a badge:
 * the chat itself is showing those messages.
 */
export default function RoomSidebar({ activeRoomId }) {
  const { user } = useAuth();
  const isMonitor = user.role === 'MANAGER' || user.role === 'SUPERVISOR';
  const [syncTick, setSyncTick] = useState(0);
  const [result, setResult] = useState({ rooms: null, error: '' });
  const [bumps, setBumps] = useState({}); // live unread added since the list was last fetched
  const heard = useRef(new Set()); // message ids already counted (one event can arrive on 2 channels)

  useEffect(() => {
    let cancelled = false;
    apiJson('/api/rooms?status=ACTIVE&limit=100')
      .then((data) => {
        if (cancelled) return;
        setResult({ rooms: data.rooms, error: '' });
        setBumps({});
      })
      .catch((err) => !cancelled && setResult((cur) => ({ ...cur, error: err.message })));
    return () => {
      cancelled = true;
    };
  }, [syncTick]);

  const sync = useCallback(() => setSyncTick((t) => t + 1), []);

  const onMessage = useCallback(
    (event) => {
      const message = event?.message;
      if (!message || message.sender.id === user.id || heard.current.has(message.id)) return;
      heard.current.add(message.id);
      if (heard.current.size > 500) heard.current = new Set([...heard.current].slice(-200));
      if (message.roomId === activeRoomId) return;
      setBumps((b) => ({ ...b, [message.roomId]: (b[message.roomId] ?? 0) + 1 }));
    },
    [user.id, activeRoomId],
  );

  // Your own channel: messages for your rooms, plus being added to / removed from a room.
  usePusherChannel(userChannel(user.id), {
    handlers: {
      [EVENTS.MESSAGE_NEW]: onMessage,
      [EVENTS.MEMBER_ADDED]: sync,
      [EVENTS.MEMBER_REMOVED]: sync,
      [EVENTS.ROOM_ARCHIVED]: sync,
    },
    onSync: sync, // first subscription and every reconnect
  });
  // Managers and supervisors also watch every room through the monitor channel.
  usePusherChannel(isMonitor ? MONITOR_CHANNEL : null, {
    handlers: {
      [EVENTS.MESSAGE_NEW]: onMessage,
      [EVENTS.ROOM_CREATED]: sync,
      [EVENTS.ROOM_UPDATED]: sync,
      [EVENTS.ROOM_ARCHIVED]: sync,
    },
  });

  const rooms = result.rooms ?? [];

  return (
    <nav aria-label="Flight rooms" className="ft-panel" style={{ '--ft-stripe': 'linear-gradient(90deg,#38bdf8,#6366f1)' }}>
      <h2 className="px-4 pb-2.5 pt-5 text-3xl font-semibold leading-none" style={{ fontFamily: 'var(--font-ft-display)' }}>
        {isMonitor ? 'Active flights' : 'My flights'}
      </h2>
      {result.error && !result.rooms && (
        <p role="alert" className="px-4 py-2 text-xs text-red-700">
          {result.error}
        </p>
      )}
      {result.rooms === null && !result.error && (
        <div className="space-y-2 px-4 pb-4" aria-hidden="true">
          <div className="ft-skel h-10" />
          <div className="ft-skel h-10" />
          <div className="ft-skel h-10" />
        </div>
      )}
      {result.rooms && rooms.length === 0 && (
        <p className="px-4 pb-4 text-xs text-slate-500">No active flights.</p>
      )}
      <ul className="max-h-[60vh] divide-y divide-slate-100 overflow-y-auto border-t border-slate-100">
        {rooms.map((room) => {
          const active = room.id === activeRoomId;
          const unread = active ? 0 : room.unread + (bumps[room.id] ?? 0);
          return (
            <li key={room.id}>
              <Link
                href={`/rooms/${room.id}`}
                aria-current={active ? 'page' : undefined}
                data-testid={`sidebar-room-${room.flightNumber}`}
                className="ft-roomlink flex items-center justify-between gap-2 px-4 py-3 text-sm"
              >
                <span className="min-w-0">
                  <span
                    className={`block truncate text-2xl leading-none ${unread ? 'font-bold' : 'font-semibold'}`}
                    style={{ fontFamily: 'var(--font-ft-display)' }}
                  >
                    {room.flightNumber}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-slate-500">
                    {room.origin || room.destination
                      ? `${room.origin || '—'} → ${room.destination || '—'} · `
                      : ''}
                    {room.flightDate}
                  </span>
                </span>
                <UnreadBadge count={unread} className="shrink-0" />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
