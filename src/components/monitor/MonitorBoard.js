'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useMonitorBoard } from '@/hooks/useMonitorBoard';
import { useCountUp } from '@/hooks/useCountUp';
import { describeDeparture, isDelayed, minutesToDeparture } from '@/lib/monitor';
import { timeOf } from '@/lib/format';
import { ErrorBanner } from '@/components/ui/Field';
import { useRealtime } from '@/components/realtime/RealtimeProvider';
import { fontClasses } from '@/components/auth-ui/fonts';

function useNow(intervalMs) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

const DISPLAY = { fontFamily: 'var(--font-ft-display)' };

const ICONS = {
  today: <path d="M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z" />,
  active: <path d="M2.5 12.5 21 4l-5 17-4.2-6.8L2.5 12.5Zm9.3 1.7L21 4" />,
  archived: <path d="M4 7h16v3H4V7Zm1 3v9h14v-9M9.5 14h5" />,
  pending: <path d="M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z" />,
  delayed: <path d="M12 4 2.5 20h19L12 4Zm0 6v5m0 3v.01" />,
};

function StatCard({ id, label, value, tone = 'slate', delay = 0 }) {
  const shown = useCountUp(value);
  const tones = {
    slate: 'bg-slate-900 text-amber-300',
    red: 'bg-red-500 text-white',
  };
  return (
    <div data-testid={`stat-${id}`} className="ft-tile ft-rise p-4 sm:p-5" style={{ '--ft-d': `${200 + delay}ms` }}>
      <div className="flex items-center justify-between gap-3">
        <div className="text-sm font-medium text-slate-500">{label}</div>
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${tones[tone]}`} aria-hidden="true">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            {ICONS[id]}
          </svg>
        </span>
      </div>
      <div
        className={`mt-3 text-5xl font-semibold leading-none tabular-nums ${tone === 'red' ? 'text-red-600' : 'text-slate-900'}`}
        style={DISPLAY}
      >
        {shown ?? '–'}
      </div>
    </div>
  );
}

const MAX_CHIPS = 4;
const RING_R = 30;
const RING_C = 2 * Math.PI * RING_R;

function ProgressRing({ pct, color }) {
  const shown = useCountUp(pct, { initial: 0, duration: 900 });
  return (
    <div className="relative h-[76px] w-[76px] shrink-0">
      <svg viewBox="0 0 76 76" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="38" cy="38" r={RING_R} fill="none" stroke="rgba(16,26,44,0.09)" strokeWidth="7" />
        <circle
          cx="38"
          cy="38"
          r={RING_R}
          fill="none"
          stroke={color}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={RING_C}
          strokeDashoffset={RING_C * (1 - Math.min(100, pct) / 100)}
          className="ft-ring-arc"
        />
      </svg>
      <span
        className="absolute inset-0 flex items-baseline justify-center pt-[1.45rem] font-semibold leading-none tabular-nums"
        style={DISPLAY}
      >
        <span className={shown >= 100 ? 'text-[1.4rem]' : 'text-[1.7rem]'}>{shown}</span>
        <span className="ml-px text-[0.7rem] font-medium text-slate-500">%</span>
      </span>
    </div>
  );
}

function FlightCard({ entry, now, index }) {
  const { room, checklist, pendingLabels, lastUpdate } = entry;
  const delayed = isDelayed({ scheduledDeparture: room.scheduledDeparture, done: checklist.done, total: checklist.total }, now);
  const complete = checklist.total > 0 && checklist.done >= checklist.total;
  const minutes = minutesToDeparture(room.scheduledDeparture, now);
  const pct = checklist.total === 0 ? 0 : Math.round((checklist.done / checklist.total) * 100);
  const shown = pendingLabels.slice(0, MAX_CHIPS);
  const extra = pendingLabels.length - shown.length;
  const hasRoute = Boolean(room.origin || room.destination);

  const stripe = delayed
    ? 'linear-gradient(90deg,#ef4444,#f97316)'
    : complete
      ? 'linear-gradient(90deg,#10b981,#34d399)'
      : 'linear-gradient(90deg,#38bdf8,#6366f1)';
  const ringColor = delayed ? '#ef4444' : complete ? '#10b981' : '#6366f1';

  return (
    <li
      data-testid={`monitor-${room.flightNumber}`}
      data-delayed={delayed ? 'true' : 'false'}
      className={`ft-fcard ft-rise flex flex-col p-5 pt-6 ${delayed ? 'ft-glow border-red-300' : ''}`}
      style={{ '--ft-stripe': stripe, '--ft-d': `${Math.min(index, 8) * 70 + 350}ms` }}
    >
      <span key={`${checklist.done}-${lastUpdate?.at ?? ''}`} className="ft-flash" aria-hidden="true" />

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-4xl font-semibold leading-none tracking-tight" style={DISPLAY}>
            {room.flightNumber}
          </div>
          <div className="mt-1.5 text-sm text-slate-500">{room.flightDate}</div>
        </div>
        {delayed ? (
          <span className="shrink-0 rounded-full bg-red-100 px-2.5 py-1 text-xs font-semibold text-red-800">Delay risk</span>
        ) : complete ? (
          <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800">All done</span>
        ) : null}
      </div>

      {hasRoute && (
        <div className="mt-4 flex items-center gap-3 text-3xl font-semibold" style={DISPLAY}>
          <span>{room.origin || '—'}</span>
          <span className="ft-route" aria-hidden="true" />
          <span>{room.destination || '—'}</span>
          <span className="sr-only">
            from {room.origin || 'unknown'} to {room.destination || 'unknown'}
          </span>
        </div>
      )}

      <div className={`mt-4 text-sm ${delayed ? 'font-semibold text-red-700' : 'text-slate-700'}`}>
        {describeDeparture(minutes)}
        <span className="text-slate-500">
          {' '}
          · {new Date(room.scheduledDeparture).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
        </span>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl bg-slate-50 p-3 sm:p-3.5">
        <ProgressRing pct={pct} color={ringColor} />
        <div className="min-w-[6.5rem] flex-1">
          <div className="text-3xl font-semibold leading-none tabular-nums" style={DISPLAY}>
            {checklist.done}
            <span className="text-slate-400">/</span>
            {checklist.total}
          </div>
          <div className="mt-1 text-sm leading-snug text-slate-600">operations done</div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
            <div
              className="h-full rounded-full transition-[width] duration-700 ease-out"
              style={{ width: `${pct}%`, background: ringColor }}
            />
          </div>
        </div>
      </div>

      {shown.length > 0 && (
        <ul aria-label="Pending operations" className="mt-4 flex flex-wrap gap-1.5">
          {shown.map((label, i) => (
            <li key={`${label}-${i}`} className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700">
              {label}
            </li>
          ))}
          {extra > 0 && <li className="rounded-full bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white">+{extra} more</li>}
        </ul>
      )}

      <div data-testid="last-update" className="mt-4 text-xs leading-relaxed text-slate-500">
        {lastUpdate
          ? `${lastUpdate.label} ${lastUpdate.kind === 'completed' ? `done${lastUpdate.by ? ` by ${lastUpdate.by.name}` : ''}` : 'reset by a manager'} · ${timeOf(lastUpdate.at)}`
          : 'No operations ticked yet'}
      </div>

      <div className="mt-auto pt-5">
        <Link href={`/rooms/${room.id}`} className="ft-btn-dark">
          Open room
        </Link>
      </div>
    </li>
  );
}

function LivePill() {
  const { status } = useRealtime();
  const map = {
    connected: ['bg-emerald-500', 'Live'],
    connecting: ['bg-amber-400', 'Connecting…'],
    reconnecting: ['bg-amber-400', 'Reconnecting…'],
    offline: ['bg-red-500', 'Offline'],
    disabled: ['bg-slate-400', 'Live off'],
  };
  const [dot, text] = map[status] ?? map.connecting;
  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-slate-900 px-3 py-1 text-xs font-semibold text-white">
      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${dot} ${status === 'connected' ? 'ft-pulse text-emerald-400' : ''}`} />
      {text}
    </span>
  );
}

function SkeletonCards() {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <li key={i} className="ft-tile space-y-4 p-5">
          <div className="ft-skel h-10 w-1/2" />
          <div className="ft-skel h-8 w-full" />
          <div className="ft-skel h-20 w-full" />
          <div className="ft-skel h-10 w-1/3" />
        </li>
      ))}
    </ul>
  );
}

export default function MonitorBoard() {
  const { rooms, summary, error, reloading, reload } = useMonitorBoard();
  const now = useNow(30000);

  const board = rooms ?? [];
  const delayedCount = board.filter((e) => isDelayed({ scheduledDeparture: e.room.scheduledDeparture, done: e.checklist.done, total: e.checklist.total }, now)).length;
  const pendingOps = board.reduce((sum, e) => sum + e.checklist.pending, 0);
  const ordered = [...board].sort((a, b) => {
    const da = isDelayed({ scheduledDeparture: a.room.scheduledDeparture, done: a.checklist.done, total: a.checklist.total }, now);
    const db = isDelayed({ scheduledDeparture: b.room.scheduledDeparture, done: b.checklist.done, total: b.checklist.total }, now);
    if (da !== db) return da ? -1 : 1;
    return new Date(a.room.scheduledDeparture) - new Date(b.room.scheduledDeparture);
  });

  return (
    <div className={`${fontClasses} space-y-6`} style={{ fontFamily: 'var(--font-ft-body), ui-sans-serif, system-ui, sans-serif' }}>
      <div className="relative z-10 -mt-11 grid grid-cols-2 gap-3 px-3 sm:-mt-12 sm:gap-4 sm:px-6 lg:grid-cols-5">
        <StatCard id="today" label="Flights today" value={summary?.flightsToday} delay={0} />
        <StatCard id="active" label="Active flights" value={rooms ? board.length : null} delay={60} />
        <StatCard id="archived" label="Archived today" value={summary?.archived} delay={120} />
        <StatCard id="pending" label="Pending operations" value={rooms ? pendingOps : null} delay={180} />
        <StatCard id="delayed" label="Delay risk" value={rooms ? delayedCount : null} tone={delayedCount > 0 ? 'red' : 'slate'} delay={240} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <div className="flex items-center gap-3">
          <h2 className="text-3xl font-semibold tracking-tight" style={DISPLAY}>
            Live flight board
          </h2>
          <LivePill />
        </div>
        <button type="button" onClick={reload} disabled={reloading} className="ft-btn-ghost">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={reloading ? 'animate-spin' : ''} aria-hidden="true">
            <path d="M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5" />
          </svg>
          {reloading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>
      <ErrorBanner>{error}</ErrorBanner>
      {rooms === null && !error && (
        <>
          <p className="sr-only" role="status">Loading…</p>
          <SkeletonCards />
        </>
      )}

      <ul data-testid="monitor-board" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {ordered.map((entry, i) => (
          <FlightCard key={entry.room.id} entry={entry} now={now} index={i} />
        ))}
      </ul>

      {rooms !== null && board.length === 0 && !error && (
        <div className="ft-rise flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-slate-300 bg-white/60 px-6 py-14 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-2xl bg-slate-900 text-2xl text-amber-300" aria-hidden="true">✈</span>
          <p className="text-3xl font-semibold" style={DISPLAY}>No active flights right now</p>
          <p className="max-w-sm text-sm text-slate-600">Create a flight room from the Flights page and it will show up here live.</p>
          <Link href="/flights" className="ft-btn-dark mt-1">Go to Flights</Link>
        </div>
      )}
      <p className="text-xs text-slate-500">
        Delay risk: departure within 60 minutes and fewer than 75% of operations done.
      </p>
    </div>
  );
}
