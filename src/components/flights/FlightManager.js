'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { apiJson } from '@/lib/apiClient';
import { EVENTS, MONITOR_CHANNEL } from '@/lib/pusher/channels';
import { usePusherChannel } from '@/hooks/usePusherChannel';
import { ROOM_STATUS } from '@/models/constants';
import { ErrorBanner } from '@/components/ui/Field';
import ArchiveRoomModal from '@/components/archives/ArchiveRoomModal';
import { fontClasses } from '@/components/auth-ui/fonts';
import RoomFormModal from './RoomFormModal';

const PAGE_SIZE = 15;
const DISPLAY = { fontFamily: 'var(--font-ft-display)' };

const STATUS_STYLES = {
  ACTIVE: { pill: 'bg-emerald-100 text-emerald-800', dot: 'bg-emerald-500' },
  ARCHIVED: { pill: 'bg-slate-200 text-slate-700', dot: 'bg-slate-400' },
};

const STATUS_FILTERS = [
  { value: '', label: 'All' },
  { value: ROOM_STATUS.ACTIVE, label: 'Active' },
  { value: ROOM_STATUS.ARCHIVED, label: 'Archived' },
];

function formatDeparture(iso) {
  return new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

function StatusPill({ status }) {
  const look = STATUS_STYLES[status] ?? { pill: 'bg-slate-100 text-slate-700', dot: 'bg-slate-400' };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${look.pill}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${look.dot}`} />
      {status}
    </span>
  );
}

function Route({ room, large = false }) {
  if (!room.origin && !room.destination) return <span className="text-slate-400">—</span>;
  return (
    <span
      className={`inline-flex items-center gap-2 font-semibold ${large ? 'text-3xl' : 'text-2xl'}`}
      style={DISPLAY}
    >
      {room.origin || '—'}
      <span aria-hidden="true" className="text-base text-amber-500">✈</span>
      {room.destination || '—'}
      <span className="sr-only">
        from {room.origin || 'unknown'} to {room.destination || 'unknown'}
      </span>
    </span>
  );
}

function Progress({ done, total }) {
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  const complete = total > 0 && done >= total;
  return (
    <div className="min-w-28">
      <div className="flex items-baseline justify-between gap-2 text-xs text-slate-600">
        <span>
          {done}/{total} done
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

function RowActions({ room, user, setDialog }) {
  const active = room.status === ROOM_STATUS.ACTIVE;
  return (
    <div className="flex flex-wrap items-center gap-1 lg:justify-end">
      <Link
        href={`/rooms/${room.id}`}
        className="rounded-[10px] bg-slate-900 px-3.5 py-1.5 text-sm font-semibold text-white transition hover:bg-slate-700 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
      >
        Open
      </Link>
      {user.role === 'MANAGER' && active && (
        <Link href={`/allocation?room=${room.id}`} className="ft-link-act">
          Assign staff
        </Link>
      )}
      {room.status === ROOM_STATUS.ARCHIVED && (
        <Link href={`/archives/${room.id}`} className="ft-link-act">
          History
        </Link>
      )}
      {user.role === 'MANAGER' && active && (
        <button type="button" onClick={() => setDialog({ type: 'archive', room })} className="ft-link-act">
          Archive
        </button>
      )}
      <button
        type="button"
        disabled={!active}
        title={!active ? 'Archived rooms are read-only' : undefined}
        onClick={() => setDialog({ type: 'edit', room })}
        className="ft-link-act"
      >
        Edit
      </button>
    </div>
  );
}

function Skeletons() {
  return (
    <div className="space-y-3 p-4" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="flex items-center gap-4">
          <div className="ft-skel h-12 w-28" />
          <div className="ft-skel hidden h-8 w-28 sm:block" />
          <div className="ft-skel h-8 flex-1" />
          <div className="ft-skel hidden h-8 w-24 md:block" />
        </div>
      ))}
    </div>
  );
}

export default function FlightManager() {
  const { user } = useAuth();
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [date, setDate] = useState('');
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [liveTick, setLiveTick] = useState(0); // live refetch: silent, no loading flicker

  const [result, setResult] = useState({ key: null, data: null, error: '' });
  const [dialog, setDialog] = useState(null); // { type: 'create' | 'edit' | 'archive', room? }
  const [notice, setNotice] = useState('');

  // Debounce typing in the search box.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
  if (search) params.set('search', search);
  if (status) params.set('status', status);
  if (date) params.set('date', date);
  const queryString = params.toString();
  const queryKey = `${queryString}#${reloadKey}`;
  const loading = result.key !== queryKey;

  useEffect(() => {
    let cancelled = false;
    apiJson(`/api/rooms?${queryString}`)
      .then((data) => {
        if (!cancelled) setResult({ key: queryKey, data, error: '' });
      })
      .catch((err) => {
        if (!cancelled) setResult({ key: queryKey, data: null, error: err.message });
      });
    return () => {
      cancelled = true;
    };
  }, [queryString, queryKey, liveTick]);

  // Live board: every change anywhere refreshes the list (debounced, so a burst is one refetch).
  const liveTimer = useRef(null);
  useEffect(() => () => clearTimeout(liveTimer.current), []);
  const scheduleRefetch = useCallback(() => {
    clearTimeout(liveTimer.current);
    liveTimer.current = setTimeout(() => setLiveTick((t) => t + 1), 400);
  }, []);

  usePusherChannel(MONITOR_CHANNEL, {
    handlers: {
      [EVENTS.CHECKLIST_UPDATED]: (event) => {
        // Show the new progress at once, then let the refetch confirm it.
        if (event?.summary) {
          setResult((prev) =>
            prev.data
              ? {
                  ...prev,
                  data: {
                    ...prev.data,
                    rooms: prev.data.rooms.map((r) =>
                      r.id === event.roomId
                        ? { ...r, checklist: { total: event.summary.total, done: event.summary.done } }
                        : r,
                    ),
                  },
                }
              : prev,
          );
        }
        scheduleRefetch();
      },
      [EVENTS.ROOM_CREATED]: scheduleRefetch,
      [EVENTS.ROOM_UPDATED]: scheduleRefetch,
      [EVENTS.ROOM_ARCHIVED]: scheduleRefetch,
      [EVENTS.MEMBER_ADDED]: scheduleRefetch,
      [EVENTS.MEMBER_REMOVED]: scheduleRefetch,
    },
    onSync: scheduleRefetch,
  });

  const rooms = result.data?.rooms ?? [];
  const pagination = result.data?.pagination;

  function onSaved({ room, created, checklistItems }) {
    setDialog(null);
    setNotice(
      created
        ? `Flight room ${room.flightNumber} created with ${checklistItems} checklist item${checklistItems === 1 ? '' : 's'}.`
        : `Saved changes to ${room.flightNumber}.`,
    );
    setReloadKey((k) => k + 1);
  }

  return (
    <section
      className={`${fontClasses} flex flex-col gap-5`}
      style={{ fontFamily: 'var(--font-ft-body), ui-sans-serif, system-ui, sans-serif' }}
    >
      <div className="ft-band ft-pass-in px-6 pb-9 pt-7 sm:px-9 sm:pt-9">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <h1 className="text-5xl font-semibold leading-none tracking-tight sm:text-6xl" style={DISPLAY}>
              Flight management
            </h1>
            <p className="mt-3 max-w-md text-base text-slate-300">
              One room per turnaround. Create rooms and keep details current.
            </p>
            {pagination && (
              <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-sm font-medium text-amber-200">
                <span aria-hidden="true" className="ft-pulse h-2 w-2 rounded-full bg-emerald-400 text-emerald-400/60" />
                {pagination.total} {pagination.total === 1 ? 'room' : 'rooms'} match
              </p>
            )}
          </div>
          <button type="button" onClick={() => setDialog({ type: 'create' })} className="ft-btn-amber !px-5 !py-3">
            <span aria-hidden="true" className="text-lg leading-none">+</span>
            Create flight room
          </button>
        </div>
      </div>

      <div className="ft-toolbar ft-rise grid gap-3 p-3 lg:grid-cols-[1fr_auto_auto] lg:items-center" style={{ '--ft-d': '120ms' }}>
        <div className="relative">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="search"
            aria-label="Search flights"
            placeholder="Search flight number or airport"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="ft-input-s !pl-10"
          />
        </div>
        <div role="group" aria-label="Filter by status" className="ft-segs w-full justify-between lg:w-auto">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.label}
              type="button"
              aria-pressed={status === f.value}
              onClick={() => {
                setStatus(f.value);
                setPage(1);
              }}
              className="ft-seg-btn flex-1 lg:flex-none"
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            type="date"
            aria-label="Filter by flight date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setPage(1);
            }}
            className="ft-input-s"
          />
          {date && (
            <button
              type="button"
              onClick={() => {
                setDate('');
                setPage(1);
              }}
              className="ft-btn-ghost"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {notice && (
        <p
          role="status"
          className="ft-rise flex items-start justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <span className="flex items-start gap-2">
            <span aria-hidden="true" className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-500 text-xs font-bold text-white">✓</span>
            {notice}
          </span>
          <button type="button" onClick={() => setNotice('')} aria-label="Dismiss message" className="-my-1 rounded-lg px-2 text-lg leading-none text-emerald-800 hover:bg-emerald-100">
            ×
          </button>
        </p>
      )}
      <ErrorBanner>{result.error}</ErrorBanner>

      <div
        className={`ft-tile overflow-hidden transition-opacity ${loading && result.data ? 'opacity-60' : ''}`}
        aria-busy={loading}
      >
        {loading && !result.data && (
          <>
            <p className="sr-only" role="status">Loading…</p>
            <Skeletons />
          </>
        )}

        {/* Desktop: table */}
        {(result.data || !loading) && (
          <table className="hidden w-full text-left text-sm lg:table">
            <thead className="border-b border-slate-200 bg-slate-50 text-sm text-slate-500">
              <tr>
                <th scope="col" className="px-5 py-3.5 font-semibold">Flight</th>
                <th scope="col" className="px-4 py-3.5 font-semibold">Route</th>
                <th scope="col" className="px-4 py-3.5 font-semibold">Scheduled departure</th>
                <th scope="col" className="px-4 py-3.5 font-semibold">Status</th>
                <th scope="col" className="px-4 py-3.5 font-semibold">Checklist</th>
                <th scope="col" className="px-4 py-3.5 font-semibold">Staff</th>
                <th scope="col" className="px-5 py-3.5 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rooms.map((room, i) => (
                <tr
                  key={room.id}
                  data-testid={`room-row-${room.flightNumber}`}
                  className="ft-trow ft-rise"
                  style={{ '--ft-d': `${Math.min(i, 10) * 40 + 160}ms` }}
                >
                  <td className="px-5 py-4">
                    <div className="text-3xl font-semibold leading-none tracking-tight" style={DISPLAY}>{room.flightNumber}</div>
                    <div className="mt-1 text-xs text-slate-500">{room.flightDate}</div>
                  </td>
                  <td className="px-4 py-4"><Route room={room} /></td>
                  <td className="px-4 py-4 text-slate-700">{formatDeparture(room.scheduledDeparture)}</td>
                  <td className="px-4 py-4"><StatusPill status={room.status} /></td>
                  <td className="px-4 py-4"><Progress done={room.checklist.done} total={room.checklist.total} /></td>
                  <td className="px-4 py-4">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                        <circle cx="9" cy="8" r="3.2" />
                        <path d="M3 20c.5-3.4 3-5 6-5s5.5 1.6 6 5M16 5.2a3.2 3.2 0 0 1 0 5.6M18 15.3c1.7.6 2.7 2 3 4.7" />
                      </svg>
                      {room.memberCount}
                    </span>
                  </td>
                  <td className="px-5 py-4"><RowActions room={room} user={user} setDialog={setDialog} /></td>
                </tr>
              ))}
              {!loading && rooms.length === 0 && !result.error && (
                <tr>
                  <td colSpan={7} className="px-4 py-14 text-center">
                    <EmptyState onCreate={() => setDialog({ type: 'create' })} />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}

        {/* Phones and tablets: cards */}
        {(result.data || !loading) && (
          <ul className="divide-y divide-slate-100 lg:hidden">
            {rooms.map((room, i) => (
              <li
                key={room.id}
                data-testid={`room-card-${room.flightNumber}`}
                className="ft-rise space-y-3.5 p-4 sm:p-5"
                style={{ '--ft-d': `${Math.min(i, 8) * 50 + 160}ms` }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-4xl font-semibold leading-none tracking-tight" style={DISPLAY}>{room.flightNumber}</div>
                    <div className="mt-1 text-xs text-slate-500">{room.flightDate}</div>
                  </div>
                  <StatusPill status={room.status} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                  <Route room={room} large />
                  <span className="text-sm text-slate-600">{formatDeparture(room.scheduledDeparture)}</span>
                </div>
                <div className="flex items-end justify-between gap-4">
                  <div className="flex-1"><Progress done={room.checklist.done} total={room.checklist.total} /></div>
                  <span className="text-sm font-semibold text-slate-700">{room.memberCount} staff</span>
                </div>
                <RowActions room={room} user={user} setDialog={setDialog} />
              </li>
            ))}
            {!loading && rooms.length === 0 && !result.error && (
              <li className="px-4 py-12"><EmptyState onCreate={() => setDialog({ type: 'create' })} /></li>
            )}
          </ul>
        )}
      </div>

      {pagination && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600">
          <span>
            {pagination.total} {pagination.total === 1 ? 'room' : 'rooms'} · page {pagination.page}{' '}
            of {pagination.totalPages}
          </span>
          <div className="flex gap-2">
            <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="ft-btn-ghost">
              Previous
            </button>
            <button type="button" disabled={page >= pagination.totalPages} onClick={() => setPage((p) => p + 1)} className="ft-btn-dark">
              Next
            </button>
          </div>
        </div>
      )}

      {dialog?.type === 'archive' && (
        <ArchiveRoomModal
          room={dialog.room}
          pending={dialog.room.checklist.total - dialog.room.checklist.done}
          onClose={() => setDialog(null)}
          onArchived={() => {
            setNotice(`Flight room ${dialog.room.flightNumber} was archived.`);
            setDialog(null);
            setReloadKey((k) => k + 1);
          }}
        />
      )}

      {dialog && dialog.type !== 'archive' && (
        <RoomFormModal
          room={dialog.type === 'edit' ? dialog.room : undefined}
          onClose={() => setDialog(null)}
          onSaved={onSaved}
        />
      )}
    </section>
  );
}

function EmptyState({ onCreate }) {
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-2xl bg-slate-900 text-2xl text-amber-300" aria-hidden="true">✈</span>
      <p className="text-3xl font-semibold text-slate-900" style={DISPLAY}>No flight rooms match these filters</p>
      <p className="max-w-sm text-sm text-slate-600">Try a different search or date, or create a room for the next turnaround.</p>
      <button type="button" onClick={onCreate} className="ft-btn-amber mt-1">
        Create flight room
      </button>
    </div>
  );
}
