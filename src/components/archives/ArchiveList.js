'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { apiJson } from '@/lib/apiClient';
import { EVENTS, MONITOR_CHANNEL } from '@/lib/pusher/channels';
import { usePusherChannel } from '@/hooks/usePusherChannel';
import { ErrorBanner } from '@/components/ui/Field';
import { fontClasses } from '@/components/auth-ui/fonts';
import DeleteArchiveModal from './DeleteArchiveModal';

const PAGE_SIZE = 15;
const DISPLAY = { fontFamily: 'var(--font-ft-display)' };

const when = (iso) =>
  iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—';

function Route({ room, large = false }) {
  if (!room.origin && !room.destination) return <span className="text-slate-400">—</span>;
  return (
    <span className={`inline-flex items-center gap-2 font-semibold ${large ? 'text-3xl' : 'text-2xl'}`} style={DISPLAY}>
      {room.origin || '—'}
      <span aria-hidden="true" className="text-base text-slate-400">✈</span>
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
          style={{ width: `${pct}%`, background: complete ? 'linear-gradient(90deg,#10b981,#34d399)' : 'linear-gradient(90deg,#f59e0b,#fb7185)' }}
        />
      </div>
    </div>
  );
}

function Messages({ room }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-slate-700">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 5h16v11H9l-5 4V5Z" />
      </svg>
      <span className="font-semibold">{room.messageCount}</span>
      {room.voiceCount > 0 && <span className="text-xs text-slate-500">({room.voiceCount} voice)</span>}
    </span>
  );
}

function Actions({ room, isManager, onDelete }) {
  return (
    <div className="flex flex-wrap items-center gap-1 lg:justify-end">
      <Link
        href={`/archives/${room.id}`}
        className="rounded-[10px] bg-slate-900 px-3.5 py-1.5 text-sm font-semibold text-white transition hover:bg-slate-700 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
      >
        View
      </Link>
      {isManager && (
        <button type="button" onClick={onDelete} className="ft-link-act !text-red-700 hover:!bg-red-50">
          Delete
        </button>
      )}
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

function EmptyState({ filtered }) {
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-2xl bg-slate-900 text-2xl text-amber-300" aria-hidden="true">🗄</span>
      <p className="text-3xl font-semibold text-slate-900" style={DISPLAY}>
        {filtered ? 'No archived flights match these filters' : 'Nothing archived yet'}
      </p>
      <p className="max-w-sm text-sm text-slate-600">
        {filtered
          ? 'Try a different search or widen the date range.'
          : 'Managers archive a room from Flights or from the room itself.'}
      </p>
    </div>
  );
}

/** Archived flights: search by flight / airport, filter by flight date, open the read-only record. */
export default function ArchiveList() {
  const { user } = useAuth();
  const isManager = user.role === 'MANAGER';
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [liveTick, setLiveTick] = useState(0);
  const [result, setResult] = useState({ key: null, data: null, error: '' });
  const [deleting, setDeleting] = useState(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
  if (search) params.set('search', search);
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  const queryString = params.toString();
  const queryKey = `${queryString}#${reloadKey}`;
  const loading = result.key !== queryKey;

  useEffect(() => {
    let cancelled = false;
    apiJson(`/api/archives?${queryString}`)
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

  // A room archived or deleted anywhere shows up / disappears here without a refresh.
  const liveTimer = useRef(null);
  useEffect(() => () => clearTimeout(liveTimer.current), []);
  const scheduleRefetch = useCallback(() => {
    clearTimeout(liveTimer.current);
    liveTimer.current = setTimeout(() => setLiveTick((t) => t + 1), 400);
  }, []);
  usePusherChannel(MONITOR_CHANNEL, {
    handlers: {
      [EVENTS.ROOM_ARCHIVED]: scheduleRefetch,
      [EVENTS.ROOM_DELETED]: scheduleRefetch,
    },
    onSync: scheduleRefetch,
  });

  const archives = result.data?.archives ?? [];
  const pagination = result.data?.pagination;
  const filtered = Boolean(search || from || to);

  return (
    <section
      className={`${fontClasses} flex flex-col gap-5`}
      style={{ fontFamily: 'var(--font-ft-body), ui-sans-serif, system-ui, sans-serif' }}
    >
      <div className="ft-band ft-pass-in px-6 pb-9 pt-7 sm:px-9 sm:pt-9">
        <h1 className="text-5xl font-semibold leading-none tracking-tight sm:text-6xl" style={DISPLAY}>
          Archived flights
        </h1>
        <p className="mt-3 max-w-xl text-base leading-relaxed text-slate-300">
          Closed turnarounds, kept read-only: chat, voice notes and the checklist record.
          {isManager ? ' Only managers can delete an archive.' : ''}
        </p>
        {pagination && (
          <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-sm font-medium text-amber-200">
            <span aria-hidden="true">🗄</span>
            {pagination.total} {pagination.total === 1 ? 'archive' : 'archives'}
            {filtered ? ' match' : ''}
          </p>
        )}
      </div>

      <div className="ft-toolbar ft-rise grid gap-3 p-3 lg:grid-cols-[1fr_auto] lg:items-center" style={{ '--ft-d': '120ms' }}>
        <div className="relative">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="search"
            aria-label="Search archived flights"
            placeholder="Search flight number or airport"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="ft-input-s !pl-10"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label className="flex items-center gap-2 font-medium text-slate-600">
            From
            <input
              type="date"
              aria-label="Flight date from"
              value={from}
              max={to || undefined}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
              className="ft-input-s !w-auto"
            />
          </label>
          <label className="flex items-center gap-2 font-medium text-slate-600">
            To
            <input
              type="date"
              aria-label="Flight date to"
              value={to}
              min={from || undefined}
              onChange={(e) => {
                setTo(e.target.value);
                setPage(1);
              }}
              className="ft-input-s !w-auto"
            />
          </label>
          {(from || to) && (
            <button
              type="button"
              onClick={() => {
                setFrom('');
                setTo('');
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

      <div className={`ft-tile overflow-hidden transition-opacity ${loading && result.data ? 'opacity-60' : ''}`} aria-busy={loading}>
        {loading && !result.data && (
          <>
            <p className="sr-only" role="status">Loading…</p>
            <Skeletons />
          </>
        )}

        {(result.data || !loading) && (
          <table className="hidden w-full text-left text-sm lg:table">
            <thead className="border-b border-slate-200 bg-slate-50 text-sm text-slate-500">
              <tr>
                {['Flight', 'Route', 'Archived', 'Checklist', 'Messages', 'Staff'].map((h) => (
                  <th key={h} scope="col" className="px-4 py-3.5 font-semibold first:pl-5">
                    {h}
                  </th>
                ))}
                <th scope="col" className="px-5 py-3.5 text-right font-semibold">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {archives.map((room, i) => (
                <tr
                  key={room.id}
                  data-testid={`archive-row-${room.flightNumber}`}
                  className="ft-trow ft-rise"
                  style={{ '--ft-d': `${Math.min(i, 10) * 40 + 160}ms` }}
                >
                  <td className="px-5 py-4">
                    <div className="text-3xl font-semibold leading-none tracking-tight" style={DISPLAY}>{room.flightNumber}</div>
                    <div className="mt-1 text-xs text-slate-500">{room.flightDate}</div>
                  </td>
                  <td className="px-4 py-4"><Route room={room} /></td>
                  <td className="px-4 py-4 text-slate-700">
                    <div>{when(room.archivedAt)}</div>
                    {room.archivedBy && <div className="text-xs text-slate-500">by {room.archivedBy.name}</div>}
                  </td>
                  <td className="px-4 py-4"><Progress done={room.checklist.done} total={room.checklist.total} /></td>
                  <td className="px-4 py-4"><Messages room={room} /></td>
                  <td className="px-4 py-4 font-semibold text-slate-700">{room.memberCount}</td>
                  <td className="px-5 py-4"><Actions room={room} isManager={isManager} onDelete={() => setDeleting(room)} /></td>
                </tr>
              ))}
              {!loading && archives.length === 0 && !result.error && (
                <tr>
                  <td colSpan={7} className="px-4 py-14 text-center"><EmptyState filtered={filtered} /></td>
                </tr>
              )}
            </tbody>
          </table>
        )}

        {(result.data || !loading) && (
          <ul className="divide-y divide-slate-100 lg:hidden">
            {archives.map((room, i) => (
              <li
                key={room.id}
                data-testid={`archive-card-${room.flightNumber}`}
                className="ft-rise space-y-3.5 p-4 sm:p-5"
                style={{ '--ft-d': `${Math.min(i, 8) * 50 + 160}ms` }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-4xl font-semibold leading-none tracking-tight" style={DISPLAY}>{room.flightNumber}</div>
                    <div className="mt-1 text-xs text-slate-500">{room.flightDate}</div>
                  </div>
                  <Route room={room} large />
                </div>
                <div className="text-sm text-slate-600">
                  Archived {when(room.archivedAt)}
                  {room.archivedBy ? ` by ${room.archivedBy.name}` : ''}
                </div>
                <div className="flex items-end justify-between gap-4">
                  <div className="flex-1"><Progress done={room.checklist.done} total={room.checklist.total} /></div>
                  <Messages room={room} />
                  <span className="text-sm font-semibold text-slate-700">{room.memberCount} staff</span>
                </div>
                <Actions room={room} isManager={isManager} onDelete={() => setDeleting(room)} />
              </li>
            ))}
            {!loading && archives.length === 0 && !result.error && (
              <li className="px-4 py-12"><EmptyState filtered={filtered} /></li>
            )}
          </ul>
        )}
      </div>

      {pagination && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600">
          <span>
            {pagination.total} {pagination.total === 1 ? 'archive' : 'archives'} · page{' '}
            {pagination.page} of {pagination.totalPages}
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

      {deleting && (
        <DeleteArchiveModal
          room={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={(room) => {
            setDeleting(null);
            setNotice(`Archive ${room.flightNumber} (${room.flightDate}) was deleted.`);
            setReloadKey((k) => k + 1);
          }}
        />
      )}
    </section>
  );
}
