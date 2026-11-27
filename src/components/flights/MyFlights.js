'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { apiJson } from '@/lib/apiClient';
import { EVENTS, userChannel } from '@/lib/pusher/channels';
import { usePusherChannel } from '@/hooks/usePusherChannel';
import { ErrorBanner } from '@/components/ui/Field';
import UnreadBadge from '@/components/chat/UnreadBadge';
import NotificationList from '@/components/notifications/NotificationList';
import { useNotifications } from '@/components/notifications/NotificationsProvider';

const DISPLAY = { fontFamily: 'var(--font-ft-display)' };

function Progress({ done, total }) {
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  const complete = total > 0 && done >= total;
  return (
    <div>
      <div className="flex items-baseline justify-between text-xs text-slate-600">
        <span>
          {done}/{total} operations done
        </span>
        <span className="font-semibold tabular-nums">{pct}%</span>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-200">
        <div
          className="h-full rounded-full transition-[width] duration-700 ease-out"
          style={{
            width: `${pct}%`,
            background: complete ? 'linear-gradient(90deg,#10b981,#34d399)' : 'linear-gradient(90deg,#38bdf8,#6366f1)',
          }}
        />
      </div>
    </div>
  );
}

function CardSkeletons() {
  return (
    <ul className="grid gap-4 sm:grid-cols-2" aria-hidden="true">
      {[0, 1].map((i) => (
        <li key={i} className="ft-tile space-y-3 p-5">
          <div className="ft-skel h-10 w-32" />
          <div className="ft-skel h-6 w-48" />
          <div className="ft-skel h-4 w-40" />
          <div className="ft-skel h-2 w-full" />
          <div className="ft-skel h-10 w-32" />
        </li>
      ))}
    </ul>
  );
}

/** Staff: the active flight rooms they are currently assigned to. */
export default function MyFlights() {
  const { user } = useAuth();
  const [reloadKey, setReloadKey] = useState(0);
  const [syncTick, setSyncTick] = useState(0); // live refetch: silent, no loading flicker
  const [notice, setNotice] = useState('');
  const [bumps, setBumps] = useState({}); // live unread added since the list was last fetched
  const [result, setResult] = useState({ key: null, data: null, error: '' });
  const loading = result.key !== reloadKey;

  useEffect(() => {
    let cancelled = false;
    apiJson('/api/rooms?limit=100')
      .then((data) => {
        if (cancelled) return;
        setResult({ key: reloadKey, data, error: '' });
        setBumps({});
      })
      .catch((err) => !cancelled && setResult({ key: reloadKey, data: null, error: err.message }));
    return () => {
      cancelled = true;
    };
  }, [reloadKey, syncTick]);

  const sync = useCallback(() => setSyncTick((t) => t + 1), []);

  // Your own channel: told when a manager adds you to a flight or takes you off one.
  usePusherChannel(userChannel(user.id), {
    handlers: {
      [EVENTS.MEMBER_ADDED]: (event) => {
        setNotice(`You were added to flight ${event?.flightNumber ?? 'a new room'}.`);
        sync();
      },
      [EVENTS.MEMBER_REMOVED]: (event) => {
        setNotice(`You were removed from flight ${event?.flightNumber ?? 'a room'}.`);
        sync();
      },
      [EVENTS.ROOM_ARCHIVED]: sync,
      // A new chat message in one of your rooms: bump its badge (your own messages never arrive here).
      [EVENTS.MESSAGE_NEW]: (event) => {
        const roomId = event?.message?.roomId;
        if (roomId) setBumps((b) => ({ ...b, [roomId]: (b[roomId] ?? 0) + 1 }));
      },
    },
    onSync: sync,
  });

  const rooms = result.data?.rooms ?? [];
  const notifications = useNotifications();
  const pendingOps = rooms.reduce((sum, room) => sum + (room.checklist.total - room.checklist.done), 0);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-3xl font-semibold leading-none" style={DISPLAY}>
          My flight rooms
          {result.data && rooms.length > 0 && <span className="ft-count">{rooms.length}</span>}
        </h2>
        <button
          type="button"
          onClick={() => setReloadKey((k) => k + 1)}
          disabled={loading}
          className="ft-btn-ghost"
        >
          <span aria-hidden="true" className={loading ? 'inline-block animate-spin' : 'inline-block'}>↻</span>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      <ErrorBanner>{result.error}</ErrorBanner>
      {notice && (
        <p
          data-testid="live-notice"
          className="ft-rise flex items-start justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900"
        >
          <span className="flex items-start gap-2">
            <span aria-hidden="true" className="ft-pulse mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-sky-500 text-sky-500/60" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice('')} aria-label="Dismiss message" className="-my-1 rounded-lg px-2 text-lg leading-none text-sky-800 hover:bg-sky-100">
            ×
          </button>
        </p>
      )}

      {loading && !result.data && (
        <>
          <p className="sr-only" role="status">Loading…</p>
          <CardSkeletons />
        </>
      )}

      <ul className={`grid gap-4 transition-opacity sm:grid-cols-2 ${loading && result.data ? 'opacity-60' : ''}`}>
        {rooms.map((room, i) => {
          const complete = room.checklist.total > 0 && room.checklist.done >= room.checklist.total;
          return (
            <li
              key={room.id}
              data-testid={`my-room-${room.flightNumber}`}
              className="ft-fcard ft-rise flex flex-col p-5 pt-6"
              style={{
                '--ft-d': `${Math.min(i, 8) * 60 + 100}ms`,
                '--ft-stripe': complete ? 'linear-gradient(90deg,#10b981,#34d399)' : 'linear-gradient(90deg,#ffb224,#f97316)',
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-5xl font-semibold leading-none tracking-tight" style={DISPLAY}>
                    {room.flightNumber}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">{room.flightDate}</div>
                </div>
                <span className="flex items-center gap-2">
                  <UnreadBadge count={room.unread + (bumps[room.id] ?? 0)} />
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                    <span aria-hidden="true" className="ft-pulse h-1.5 w-1.5 rounded-full bg-emerald-500 text-emerald-500/60" />
                    {room.status}
                  </span>
                </span>
              </div>
              <div className="mt-4 text-3xl font-semibold" style={DISPLAY}>
                {room.origin || room.destination ? (
                  <span className="inline-flex items-center gap-3">
                    {room.origin || '—'}
                    <span aria-hidden="true" className="text-base text-amber-500">✈</span>
                    {room.destination || '—'}
                    <span className="sr-only">
                      {`${room.origin || '—'} → ${room.destination || '—'}`}
                    </span>
                  </span>
                ) : (
                  <span className="text-lg font-medium text-slate-500">Route not set</span>
                )}
              </div>
              <div className="mt-1 text-sm text-slate-600">
                Departs{' '}
                {new Date(room.scheduledDeparture).toLocaleString([], {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </div>
              <div className="mt-4">
                <Progress done={room.checklist.done} total={room.checklist.total} />
              </div>
              <Link href={`/rooms/${room.id}`} className="ft-btn-dark mt-5 w-full sm:w-auto sm:self-start">
                Open room <span aria-hidden="true">→</span>
              </Link>
            </li>
          );
        })}
      </ul>

      {!loading && !result.error && rooms.length === 0 && (
        <div className="ft-tile ft-rise flex flex-col items-center gap-3 px-6 py-14 text-center">
          <span aria-hidden="true" className="grid h-14 w-14 place-items-center rounded-2xl bg-slate-900 text-2xl text-amber-300">✈</span>
          <p className="text-3xl font-semibold text-slate-900" style={DISPLAY}>No flights yet</p>
          <p className="max-w-sm text-sm text-slate-600">
            You are not assigned to any flight yet. Your manager will add you to a flight room.
          </p>
        </div>
      )}

      {result.data && rooms.length > 0 && (
        <p data-testid="my-summary" className="text-sm text-slate-600">
          {rooms.length} active {rooms.length === 1 ? 'flight' : 'flights'} · {pendingOps} pending{' '}
          {pendingOps === 1 ? 'operation' : 'operations'}
        </p>
      )}

      <section aria-label="Recent notifications" className="ft-panel">
        <div className="ft-panel-head">
          <h2 className="text-3xl font-semibold leading-none" style={DISPLAY}>Recent notifications</h2>
          <button
            type="button"
            onClick={notifications.markAllRead}
            disabled={notifications.unread === 0}
            className="ft-link-act"
          >
            Mark all read
          </button>
        </div>
        <div className="border-t border-slate-100">
          <NotificationList
            items={notifications.items.slice(0, 5)}
            onOpen={(n) => !n.readAt && notifications.markRead([n.id])}
          />
        </div>
      </section>
    </div>
  );
}
