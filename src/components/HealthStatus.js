'use client';

import { useEffect, useState } from 'react';

function formatUptime(totalSeconds) {
  const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${sec}s`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}

function Tile({ label, delay, children, sub }) {
  return (
    <div className="ft-glass ft-rise p-5" style={{ '--ft-d': `${delay}ms` }}>
      <dt className="text-sm font-medium text-slate-400">{label}</dt>
      <dd className="mt-2 text-3xl font-semibold leading-tight text-white" style={{ fontFamily: 'var(--font-ft-display)' }}>
        {children}
      </dd>
      {sub && <dd className="mt-1 break-all text-xs text-slate-400">{sub}</dd>}
    </div>
  );
}

function Dot({ good }) {
  return (
    <span
      aria-hidden="true"
      className={`mr-2.5 inline-block h-3 w-3 rounded-full align-middle ${good ? 'bg-emerald-400 shadow-[0_0_12px_#34d399]' : 'bg-rose-500 shadow-[0_0_12px_#f43f5e]'}`}
    />
  );
}

function Banner({ tone, glyph, title, sub, action }) {
  return (
    <div className="ft-glass ft-pass-in flex flex-col items-start gap-6 p-6 sm:flex-row sm:items-center sm:p-8">
      <div className="ft-beacon shrink-0" style={{ '--ft-tone': tone }} aria-hidden="true">
        {glyph}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-3xl font-semibold leading-tight text-white sm:text-4xl" style={{ fontFamily: 'var(--font-ft-display)' }}>
          {title}
        </p>
        <p className="mt-1.5 text-base leading-relaxed text-slate-300">{sub}</p>
      </div>
      {action}
    </div>
  );
}

export default function HealthStatus() {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const [tick, setTick] = useState(0);
  const [checkedAt, setCheckedAt] = useState(null);

  useEffect(() => {
    const controller = new AbortController();

    fetch('/api/health', { cache: 'no-store', signal: controller.signal })
      .then(async (res) => {
        // 503 still carries a JSON body (database down) — show it.
        const data = await res.json().catch(() => null);
        if (!data) throw new Error(`Health check failed (${res.status})`);
        return data;
      })
      .then((data) => {
        setCheckedAt(new Date());
        setState({ loading: false, data, error: null });
      })
      .catch((error) => {
        if (error.name === 'AbortError') return;
        setCheckedAt(new Date());
        setState({ loading: false, data: null, error: error.message });
      });

    return () => controller.abort();
  }, [tick]);

  function recheck() {
    setState((s) => ({ ...s, loading: true }));
    setTick((t) => t + 1);
  }

  const recheckButton = (
    <button type="button" onClick={recheck} disabled={state.loading} className="ft-btn-amber shrink-0">
      {state.loading ? 'Checking…' : 'Check again'}
    </button>
  );

  if (state.loading && !state.data && !state.error) {
    return (
      <div role="status">
        <Banner tone="#ffb224" glyph="…" title="Checking API…" sub="Contacting the server and database." />
      </div>
    );
  }

  if (state.error) {
    return (
      <div role="alert" className="space-y-4">
        <Banner tone="#f43f5e" glyph="!" title="Can’t reach the health check" sub={state.error} action={recheckButton} />
      </div>
    );
  }

  const { status, uptime, timestamp, database } = state.data;
  const dbUp = database?.status === 'up';
  const healthy = status === 'ok' && dbUp;

  return (
    <div className="space-y-5" aria-busy={state.loading}>
      <div role="status">
        <Banner
          tone={healthy ? '#10b981' : '#f43f5e'}
          glyph={healthy ? '✓' : '!'}
          title={healthy ? 'All systems operational' : dbUp ? 'Service degraded' : 'Database is down'}
          sub={
            healthy
              ? 'The app and its database are responding normally.'
              : 'Some features may not work. Check again in a moment.'
          }
          action={recheckButton}
        />
      </div>

      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Status" delay={120}>
          <Dot good={status === 'ok'} />
          {status}
        </Tile>
        <Tile label="Database" delay={200}>
          <Dot good={dbUp} />
          {dbUp ? `up · ${database.latencyMs}ms` : 'down'}
        </Tile>
        <Tile label="Uptime" delay={280} sub={`${uptime}s`}>
          {formatUptime(uptime)}
        </Tile>
        <Tile label="Timestamp" delay={360} sub={timestamp}>
          {new Date(timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}
        </Tile>
      </dl>

      {checkedAt && (
        <p className="text-sm text-slate-400">
          Last checked at {checkedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}.
        </p>
      )}
    </div>
  );
}
