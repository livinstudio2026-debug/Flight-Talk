'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { apiJson } from '@/lib/apiClient';
import { EVENTS, roomChannel } from '@/lib/pusher/channels';
import { usePusherChannel } from '@/hooks/usePusherChannel';
import { ErrorBanner } from '@/components/ui/Field';
import { fontClasses } from '@/components/auth-ui/fonts';
import ChatPanel from '@/components/chat/ChatPanel';
import RoomSidebar from '@/components/chat/RoomSidebar';
import { initials, timeOf } from '@/lib/format';
import ArchiveRoomModal from '@/components/archives/ArchiveRoomModal';
import ChecklistPanel from './ChecklistPanel';

// Events and refetches can arrive out of order: never let an older copy replace a newer one.
const mergeItem = (cur, fresh) =>
  cur?.updatedAt && fresh?.updatedAt && new Date(cur.updatedAt) > new Date(fresh.updatedAt)
    ? cur
    : fresh;

function mergeList(cur, incoming) {
  if (!cur) return incoming;
  const byId = new Map(cur.map((i) => [i.id, i]));
  return incoming.map((i) => mergeItem(byId.get(i.id), i));
}

const MAX_AVATARS = 6;
const DISPLAY = { fontFamily: 'var(--font-ft-display)' };

/** Initials of the assigned team, with the full names on hover / for screen readers. */
function TeamAvatars({ members }) {
  const shown = members.slice(0, MAX_AVATARS);
  const extra = members.length - shown.length;
  return (
    <div
      data-testid="team"
      className="mt-4 flex items-center -space-x-1.5"
      aria-label={`Team: ${members.map((m) => m.name).join(', ')}`}
    >
      {shown.map((m) => (
        <span
          key={m.userId}
          title={`${m.name} · ${m.role.charAt(0)}${m.role.slice(1).toLowerCase()}`}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-xs font-semibold text-white ring-2 ring-[#0f1c34] transition hover:-translate-y-0.5 hover:bg-amber-400 hover:text-slate-900"
        >
          {initials(m.name)}
        </span>
      ))}
      {extra > 0 && (
        <span className="inline-flex h-8 min-w-8 items-center justify-center rounded-full bg-amber-400 px-1.5 text-xs font-bold text-slate-900 ring-2 ring-[#0f1c34]">
          +{extra}
        </span>
      )}
    </div>
  );
}

/**
 * Room page: sidebar (rooms + unread), header, chat and checklist, all kept live through Pusher.
 * Wide screens show the three columns; phones show one pane at a time behind tabs.
 */
export default function RoomView({ roomId }) {
  const { user } = useAuth();
  const [reloadKey, setReloadKey] = useState(0); // Refresh button: shows "Refreshing…"
  const [syncTick, setSyncTick] = useState(0); // live refetch: silent, no loading flicker
  const [result, setResult] = useState({ key: null, data: null, error: '' });
  const [items, setItems] = useState(null); // local copy so a tick shows instantly
  const [lost, setLost] = useState(''); // set when the server takes this room away from the user
  const [liveNote, setLiveNote] = useState('');
  const [pane, setPane] = useState('chat'); // phones only: 'rooms' | 'chat' | 'checklist'
  const [archiving, setArchiving] = useState(false); // manager: archive confirmation open
  const [archivedNote, setArchivedNote] = useState('');
  const hasData = useRef(false);
  const loading = result.key !== reloadKey;

  useEffect(() => {
    let cancelled = false;
    Promise.all([apiJson(`/api/rooms/${roomId}`), apiJson(`/api/rooms/${roomId}/checklist`)])
      .then(([detail, checklist]) => {
        if (cancelled) return;
        hasData.current = true;
        setResult({ key: reloadKey, data: { detail, checklist }, error: '' });
        setItems((cur) => mergeList(cur, checklist.items));
      })
      .catch((err) => {
        if (cancelled) return;
        // Already showing the room, then the server says no: assignment removed or room archived.
        if (hasData.current && (err.status === 403 || err.status === 404)) {
          setLost('You no longer have access to this flight room.');
          return;
        }
        setResult({ key: reloadKey, data: null, error: err.message });
      });
    return () => {
      cancelled = true;
    };
  }, [roomId, reloadKey, syncTick]);

  const sync = useCallback(() => setSyncTick((t) => t + 1), []);
  const swap = useCallback(
    (fresh) =>
      setItems((cur) => cur?.map((i) => (i.id === fresh.id ? mergeItem(i, fresh) : i)) ?? cur),
    [],
  );

  usePusherChannel(roomChannel(roomId), {
    handlers: {
      [EVENTS.CHECKLIST_UPDATED]: (event) => {
        if (!event?.item) return;
        swap(event.item);
        if (event.actor?.id !== user.id) {
          const verb = event.kind === 'undone' ? 'reset' : 'completed';
          setLiveNote(
            `${event.actor?.name ?? 'Someone'} ${verb} "${event.item.label}" · ${timeOf(event.at)}`,
          );
        }
      },
      [EVENTS.MEMBER_ADDED]: sync,
      [EVENTS.MEMBER_REMOVED]: (event) => {
        if (event?.userId === user.id && user.role === 'STAFF') {
          setLost('You were removed from this flight room.');
        } else {
          sync();
        }
      },
      [EVENTS.ROOM_UPDATED]: sync,
      [EVENTS.ROOM_ARCHIVED]: sync,
    },
    onSync: sync, // first subscription and every reconnect: fetch what may have been missed
    onDenied: () => setLost('You no longer have access to this flight room.'),
  });

  const room = result.data?.detail.room;
  const members = result.data?.detail.members ?? [];
  const readOnly = room ? room.status !== 'ACTIVE' : true;
  const backHref = user.role === 'STAFF' ? '/my-flights' : '/flights';
  const wrap = `${fontClasses} flex flex-col gap-5`;
  const wrapStyle = { fontFamily: 'var(--font-ft-body), ui-sans-serif, system-ui, sans-serif' };

  if (lost) {
    return (
      <section className={wrap} style={wrapStyle}>
        <p
          role="alert"
          data-testid="access-lost"
          className="ft-alert flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <span aria-hidden="true" className="mt-0.5">⚠</span>
          {lost}
        </p>
        <Link href={backHref} className="ft-btn-dark self-start">
          ← {user.role === 'STAFF' ? 'My flights' : 'Flights'}
        </Link>
      </section>
    );
  }

  const doneCount = items ? items.filter((i) => i.status === 'DONE').length : 0;

  return (
    <section className={wrap} style={wrapStyle}>
      <Link
        href={backHref}
        className="group inline-flex w-fit items-center gap-1.5 rounded-lg text-sm font-semibold text-slate-600 transition hover:text-slate-900 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
      >
        <span aria-hidden="true" className="transition-transform group-hover:-translate-x-1">←</span>
        {user.role === 'STAFF' ? 'My flights' : 'Flights'}
      </Link>

      <ErrorBanner>{result.error}</ErrorBanner>
      {loading && !result.data && (
        <>
          <p className="sr-only" role="status">Loading…</p>
          <div className="ft-skel h-44 !rounded-[28px]" aria-hidden="true" />
          <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)_20rem]" aria-hidden="true">
            <div className="ft-skel hidden h-72 lg:block" />
            <div className="ft-skel h-96" />
            <div className="ft-skel hidden h-72 lg:block" />
          </div>
        </>
      )}

      {room && (
        <>
          <div className="ft-band ft-pass-in px-6 pb-9 pt-7 sm:px-9 sm:pt-8">
            <div className="flex flex-wrap items-start justify-between gap-5">
              <div className="min-w-0">
                <h1 className="flex flex-wrap items-center gap-x-4 gap-y-2 text-5xl font-semibold leading-none tracking-tight sm:text-6xl" style={DISPLAY}>
                  <span>{room.flightNumber}</span>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 align-middle text-xs font-semibold tracking-normal ${
                      room.status === 'ACTIVE' ? 'bg-emerald-400/20 text-emerald-200' : 'bg-white/15 text-slate-200'
                    }`}
                    style={{ fontFamily: 'var(--font-ft-body)' }}
                  >
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 rounded-full ${room.status === 'ACTIVE' ? 'ft-pulse bg-emerald-400 text-emerald-400/60' : 'bg-slate-300'}`}
                    />
                    {room.status}
                  </span>
                </h1>
                <p className="mt-3 text-base text-slate-300">
                  {room.origin || room.destination ? (
                    <span className="mr-1 inline-flex items-center gap-2 text-2xl font-semibold text-white" style={DISPLAY}>
                      {room.origin || '—'}
                      <span aria-hidden="true" className="text-sm text-amber-300">✈</span>
                      {room.destination || '—'}
                      <span className="sr-only">{`${room.origin || '—'} → ${room.destination || '—'}`}</span>
                      <span aria-hidden="true" className="mx-1 text-base font-normal text-slate-400">·</span>
                    </span>
                  ) : null}
                  {room.flightDate} · departs{' '}
                  {new Date(room.scheduledDeparture).toLocaleString([], {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </p>
                {members.length > 0 && <TeamAvatars members={members} />}
              </div>
              <div className="flex flex-wrap gap-2">
                {user.role === 'MANAGER' && !readOnly && (
                  <button
                    type="button"
                    data-testid="archive-room"
                    onClick={() => setArchiving(true)}
                    className="ft-btn-amber"
                  >
                    Archive room
                  </button>
                )}
                {readOnly && ['MANAGER', 'SUPERVISOR'].includes(user.role) && (
                  <Link href={`/archives/${roomId}`} className="ft-btn-amber">
                    Archive record
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => setReloadKey((k) => k + 1)}
                  disabled={loading}
                  className="ft-btn-ghost !border-white/30 !text-white hover:!bg-white/10"
                >
                  <span aria-hidden="true" className={loading ? 'inline-block animate-spin' : 'inline-block'}>↻</span>
                  {loading ? 'Refreshing…' : 'Refresh'}
                </button>
              </div>
            </div>
          </div>

          {archivedNote && (
            <p
              role="status"
              className="ft-rise flex items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
            >
              <span aria-hidden="true" className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-500 text-xs font-bold text-white">✓</span>
              {archivedNote}
            </p>
          )}

          {readOnly && (
            <p className="ft-rise flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-100 px-4 py-3 text-sm font-medium text-slate-700">
              <span aria-hidden="true">🔒</span>
              This room is archived and read-only.
            </p>
          )}

          <div role="tablist" aria-label="Room sections" className="ft-segs ft-hide-lg w-full">
            {[
              ['chat', 'Chat'],
              ['checklist', items ? `Checklist ${doneCount}/${items.length}` : 'Checklist'],
              ['rooms', 'Flights'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={pane === id}
                onClick={() => setPane(id)}
                className="ft-seg-btn flex-1"
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)_20rem]">
            <aside className={`${pane === 'rooms' ? 'block' : 'hidden'} lg:block`}>
              <RoomSidebar activeRoomId={roomId} />
            </aside>

            <div className={`${pane === 'chat' ? 'block' : 'hidden'} min-w-0 lg:block`}>
              <ChatPanel roomId={roomId} readOnly={readOnly} reloadKey={reloadKey} members={members} />
            </div>

            <aside className={`${pane === 'checklist' ? 'block' : 'hidden'} space-y-2 lg:block`}>
              {items && (
                <>
                  <ChecklistPanel
                    roomId={roomId}
                    items={items}
                    readOnly={readOnly}
                    onChange={swap}
                  />
                  {liveNote && (
                    <p
                      data-testid="live-note"
                      className="ft-live-note flex items-start gap-2 rounded-xl bg-white px-3 py-2 text-xs text-slate-600 shadow-sm ring-1 ring-slate-200"
                    >
                      <span aria-hidden="true" className="ft-pulse mt-1 h-2 w-2 shrink-0 rounded-full bg-emerald-500 text-emerald-500/60" />
                      <span>Updated live: {liveNote}</span>
                    </p>
                  )}
                </>
              )}
            </aside>
          </div>
          {archiving && (
            <ArchiveRoomModal
              room={{ id: roomId, flightNumber: room.flightNumber }}
              pending={items ? items.filter((i) => i.status !== 'DONE').length : 0}
              onClose={() => setArchiving(false)}
              onArchived={() => {
                setArchiving(false);
                setArchivedNote(`Room ${room.flightNumber} was archived. It is now read-only.`);
                setReloadKey((k) => k + 1);
              }}
            />
          )}
        </>
      )}
    </section>
  );
}
