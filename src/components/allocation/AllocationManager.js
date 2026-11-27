'use client';

import { useEffect, useState } from 'react';
import { apiJson } from '@/lib/apiClient';
import { ErrorBanner } from '@/components/ui/Field';
import ThemedConfirm from '@/components/ui/ThemedConfirm';
import { fontClasses } from '@/components/auth-ui/fonts';

const DISPLAY = { fontFamily: 'var(--font-ft-display)' };

const ROLE_STYLES = {
  SUPERVISOR: 'bg-sky-100 text-sky-800',
  STAFF: 'bg-emerald-100 text-emerald-800',
};

const AVATARS = [
  ['#1c2b46', '#3b5b94'],
  ['#0f766e', '#14b8a6'],
  ['#9a3412', '#f59e0b'],
  ['#6d28d9', '#8b5cf6'],
  ['#be123c', '#fb7185'],
  ['#0369a1', '#38bdf8'],
];

const initials = (name = '') =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('') || '?';

function Avatar({ name }) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 997;
  const [a, b] = AVATARS[h % AVATARS.length];
  return (
    <span aria-hidden="true" className="ft-avatar" style={{ '--a': a, '--b': b }}>
      {initials(name)}
    </span>
  );
}

const roomLabel = (r) =>
  `${r.flightNumber} · ${r.flightDate}${r.origin || r.destination ? ` · ${r.origin || '—'} → ${r.destination || '—'}` : ''} (${r.memberCount} assigned)`;

function RoleBadge({ role }) {
  return (
    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${ROLE_STYLES[role] ?? 'bg-slate-100 text-slate-700'}`}>
      {role}
    </span>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-3 px-5 py-3" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex items-center gap-3">
          <div className="ft-skel h-10 w-10 !rounded-[14px]" />
          <div className="flex-1 space-y-2">
            <div className="ft-skel h-3.5 w-2/5" />
            <div className="ft-skel h-3 w-3/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

function Empty({ icon, children }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
      <span aria-hidden="true" className="grid h-12 w-12 place-items-center rounded-2xl bg-slate-900 text-xl text-amber-300">
        {icon}
      </span>
      <p className="max-w-xs text-sm text-slate-600">{children}</p>
    </div>
  );
}

export default function AllocationManager({ initialRoomId = '' }) {
  const [reloadKey, setReloadKey] = useState(0);
  const [roomId, setRoomId] = useState(initialRoomId);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState([]); // user ids ticked in the picker
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [removeTarget, setRemoveTarget] = useState(null);

  const [roomsResult, setRoomsResult] = useState({ key: null, data: null, error: '' });
  const [membersResult, setMembersResult] = useState({ key: null, data: null, error: '' });
  const [candidatesResult, setCandidatesResult] = useState({ key: null, data: null, error: '' });

  // Debounce typing in the search box.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Active rooms for the picker (member counts refresh after every change).
  const roomsKey = `rooms#${reloadKey}`;
  useEffect(() => {
    let cancelled = false;
    apiJson('/api/rooms?status=ACTIVE&limit=100')
      .then((data) => !cancelled && setRoomsResult({ key: roomsKey, data, error: '' }))
      .catch((err) => !cancelled && setRoomsResult({ key: roomsKey, data: null, error: err.message }));
    return () => {
      cancelled = true;
    };
  }, [roomsKey]);

  const rooms = roomsResult.data?.rooms ?? [];
  const room = rooms.find((r) => r.id === roomId) ?? null;
  const activeRoomId = room ? room.id : '';

  const membersKey = `${activeRoomId}#${reloadKey}`;
  useEffect(() => {
    if (!activeRoomId) return;
    let cancelled = false;
    apiJson(`/api/rooms/${activeRoomId}/members`)
      .then((data) => !cancelled && setMembersResult({ key: membersKey, data, error: '' }))
      .catch((err) => !cancelled && setMembersResult({ key: membersKey, data: null, error: err.message }));
    return () => {
      cancelled = true;
    };
  }, [activeRoomId, membersKey]);

  const candidatesKey = `${activeRoomId}|${search}#${reloadKey}`;
  useEffect(() => {
    if (!activeRoomId) return;
    let cancelled = false;
    const qs = new URLSearchParams({ limit: '100' });
    if (search) qs.set('search', search);
    apiJson(`/api/rooms/${activeRoomId}/assignable?${qs}`)
      .then((data) => !cancelled && setCandidatesResult({ key: candidatesKey, data, error: '' }))
      .catch(
        (err) => !cancelled && setCandidatesResult({ key: candidatesKey, data: null, error: err.message }),
      );
    return () => {
      cancelled = true;
    };
  }, [activeRoomId, search, candidatesKey]);

  const members = membersResult.key === membersKey ? (membersResult.data?.members ?? []) : [];
  const candidates = candidatesResult.key === candidatesKey ? (candidatesResult.data?.users ?? []) : [];
  const membersLoading = Boolean(activeRoomId) && membersResult.key !== membersKey;
  const candidatesLoading = Boolean(activeRoomId) && candidatesResult.key !== candidatesKey;
  const loadError =
    (membersResult.key === membersKey && membersResult.error) ||
    (candidatesResult.key === candidatesKey && candidatesResult.error) ||
    '';

  const visibleSelected = selected.filter((id) => candidates.some((c) => c.id === id));
  const allShownSelected = candidates.length > 0 && visibleSelected.length === candidates.length;

  function pickRoom(event) {
    setRoomId(event.target.value);
    setSelected([]);
    setSearchInput('');
    setSearch('');
    setNotice('');
    setError('');
  }

  const toggle = (id) =>
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  async function assign() {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const result = await apiJson(`/api/rooms/${room.id}/members`, {
        method: 'POST',
        json: { userIds: visibleSelected },
      });
      const names = result.assigned.map((u) => u.name).join(', ');
      const skipped = result.alreadyAssigned.length;
      setNotice(
        `${result.assigned.length > 0 ? `Assigned ${names} to ${room.flightNumber}.` : 'Nobody new was assigned.'}${
          skipped > 0 ? ` ${skipped} already in the room.` : ''
        }`,
      );
      setSelected([]);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmRemove() {
    await apiJson(`/api/rooms/${room.id}/members/${removeTarget.userId}`, { method: 'DELETE' });
    setNotice(`${removeTarget.name} was removed from ${room.flightNumber}.`);
    setRemoveTarget(null);
    setReloadKey((k) => k + 1);
  }

  return (
    <section
      className={`${fontClasses} flex flex-col gap-5`}
      style={{ fontFamily: 'var(--font-ft-body), ui-sans-serif, system-ui, sans-serif' }}
    >
      {/* ---- hero band ---- */}
      <div className="ft-band ft-pass-in px-6 pb-10 pt-7 sm:px-9 sm:pt-9">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div className="min-w-0">
            <h1 className="text-5xl font-semibold leading-none tracking-tight sm:text-6xl" style={DISPLAY}>
              Staff allocation
            </h1>
            <p className="mt-3 max-w-lg text-base text-slate-300">
              Choose a flight room, then add or remove the people who work that turnaround. Only assigned
              people can see the room.
            </p>
          </div>
          {room && (
            <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-sm font-medium text-amber-200">
              <span aria-hidden="true" className="ft-pulse h-2 w-2 rounded-full bg-emerald-400 text-emerald-400/60" />
              {members.length} on {room.flightNumber}
            </p>
          )}
        </div>
      </div>

      {/* ---- flight picker ---- */}
      <div className="ft-toolbar ft-rise p-4 sm:p-5" style={{ '--ft-d': '120ms' }}>
        <label htmlFor="allocation-room" className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-800">
          <span aria-hidden="true" className="text-amber-500">✈</span>
          Flight room
        </label>
        <select id="allocation-room" value={activeRoomId} onChange={pickRoom} className="ft-select max-w-2xl">
          <option value="">Select a flight…</option>
          {rooms.map((r) => (
            <option key={r.id} value={r.id}>
              {roomLabel(r)}
            </option>
          ))}
        </select>
        {!roomsResult.key && (
          <div className="ft-skel mt-3 h-4 w-48" aria-hidden="true" />
        )}
        {roomsResult.key && !roomsResult.error && rooms.length === 0 && (
          <p className="mt-3 text-sm text-slate-500">
            No active flight rooms yet. Create one under Flights first.
          </p>
        )}
      </div>

      <ErrorBanner>{roomsResult.error || loadError}</ErrorBanner>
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

      {!room && roomsResult.key && rooms.length > 0 && (
        <div className="ft-tile ft-rise">
          <Empty icon="✈">Pick a flight above to see who is assigned and to add more people.</Empty>
        </div>
      )}

      {room && (
        <>
          {/* ---- selected flight ticket ---- */}
          <div className="ft-ticket flex flex-wrap items-center justify-between gap-x-8 gap-y-3 px-7 py-5">
            <div>
              <div className="text-xs font-semibold uppercase tracking-widest text-slate-500">Flight</div>
              <div className="text-5xl font-semibold leading-none tracking-tight" style={DISPLAY}>{room.flightNumber}</div>
            </div>
            <div className="flex min-w-[10rem] flex-1 items-center gap-3 text-3xl font-semibold" style={DISPLAY}>
              <span>{room.origin || '—'}</span>
              <span className="ft-route" aria-hidden="true" />
              <span>{room.destination || '—'}</span>
            </div>
            <div className="text-right">
              <div className="text-xs font-semibold uppercase tracking-widest text-slate-500">Date</div>
              <div className="text-xl font-semibold" style={DISPLAY}>{room.flightDate}</div>
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            {/* ---- picker ---- */}
            <div className="ft-panel ft-rise flex flex-col" style={{ '--ft-d': '80ms', '--ft-stripe': 'linear-gradient(90deg,#ffb224,#f97316)' }}>
              <div className="ft-panel-head">
                <h2 className="text-3xl font-semibold leading-none" style={DISPLAY}>
                  Add people to {room.flightNumber}
                </h2>
                {visibleSelected.length > 0 && <span className="ft-count" key={visibleSelected.length}>{visibleSelected.length}</span>}
              </div>
              <div className="relative px-5 pb-3">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="pointer-events-none absolute left-8 top-1/2 -translate-y-[calc(50%+6px)] text-slate-400" aria-hidden="true">
                  <circle cx="11" cy="11" r="7" />
                  <path d="m20 20-3.5-3.5" />
                </svg>
                <input
                  type="search"
                  aria-label="Search people"
                  placeholder="Search by name or employee ID"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  className="ft-input-s !pl-10"
                />
              </div>

              <div
                className={`max-h-96 min-h-40 overflow-y-auto border-t border-slate-100 transition-opacity ${candidatesLoading ? 'opacity-60' : ''}`}
                aria-busy={candidatesLoading}
              >
                {candidatesLoading && candidates.length === 0 && <ListSkeleton />}
                {candidates.length > 0 && (
                  <label className="flex cursor-pointer items-center gap-3 border-b border-slate-100 bg-slate-50 px-5 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <input
                      type="checkbox"
                      className="ft-check"
                      checked={allShownSelected}
                      onChange={() => setSelected(allShownSelected ? [] : candidates.map((c) => c.id))}
                    />
                    Select all shown ({candidates.length})
                  </label>
                )}
                <ul>
                  {candidates.map((c, i) => (
                    <li key={c.id}>
                      <label
                        className="ft-person ft-person-in cursor-pointer"
                        data-on={selected.includes(c.id) ? '1' : '0'}
                        style={{ '--ft-d': `${Math.min(i, 8) * 35}ms` }}
                      >
                        <input
                          type="checkbox"
                          className="ft-check"
                          checked={selected.includes(c.id)}
                          onChange={() => toggle(c.id)}
                          data-testid={`pick-${c.employeeId}`}
                        />
                        <Avatar name={c.name} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[0.95rem] font-semibold">{c.name}</span>
                          <span className="block truncate text-xs text-slate-500">
                            {c.employeeId}
                            {c.department ? ` · ${c.department}` : ''}
                          </span>
                        </span>
                        <RoleBadge role={c.role} />
                      </label>
                    </li>
                  ))}
                </ul>
                {!candidatesLoading && candidates.length === 0 && (
                  <Empty icon={search ? '🔍' : '✓'}>
                    {search ? 'Nobody matches that search.' : 'Everyone available is already in this room.'}
                  </Empty>
                )}
              </div>

              <div className="px-5 pt-3 empty:hidden">
                <ErrorBanner>{error}</ErrorBanner>
              </div>
              <div className="ft-actionbar mt-auto">
                <span className="text-sm font-medium text-slate-600">{visibleSelected.length} selected</span>
                <button
                  type="button"
                  onClick={assign}
                  disabled={busy || visibleSelected.length === 0}
                  className="ft-btn-amber"
                >
                  {busy ? (
                    <>
                      <span aria-hidden="true" className="ft-takeoff">✈</span>
                      Assigning…
                    </>
                  ) : (
                    `Assign selected (${visibleSelected.length})`
                  )}
                </button>
              </div>
            </div>

            {/* ---- current members ---- */}
            <div className="ft-panel ft-rise flex flex-col" style={{ '--ft-d': '160ms', '--ft-stripe': 'linear-gradient(90deg,#10b981,#38bdf8)' }}>
              <div className="ft-panel-head">
                <h2 className="text-3xl font-semibold leading-none" style={DISPLAY}>
                  Assigned to {room.flightNumber} ({members.length})
                </h2>
              </div>
              <div className="min-h-40 border-t border-slate-100">
                {membersLoading && members.length === 0 && <ListSkeleton />}
                <ul className={`transition-opacity ${membersLoading ? 'opacity-60' : ''}`}>
                  {members.map((m, i) => (
                    <li
                      key={m.userId}
                      data-testid={`member-${m.employeeId}`}
                      className="ft-person ft-person-in flex-wrap sm:flex-nowrap"
                      style={{ '--ft-d': `${Math.min(i, 8) * 35}ms` }}
                    >
                      <Avatar name={m.name} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[0.95rem] font-semibold">{m.name}</span>
                        <span className="block truncate text-xs text-slate-500">
                          {m.employeeId} · added{' '}
                          {new Date(m.assignedAt).toLocaleString([], {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                          {m.assignedBy ? ` by ${m.assignedBy}` : ''}
                        </span>
                      </span>
                      <RoleBadge role={m.role} />
                      <button
                        type="button"
                        onClick={() => setRemoveTarget(m)}
                        className="rounded-[10px] px-3 py-1.5 text-sm font-semibold text-red-700 transition hover:bg-red-50 active:scale-95 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-red-300"
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
                {!membersLoading && members.length === 0 && (
                  <Empty icon="👥">Nobody is assigned yet. Pick people on the left.</Empty>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {removeTarget && (
        <ThemedConfirm
          title="Remove from flight room"
          confirmLabel="Remove"
          danger
          onConfirm={confirmRemove}
          onClose={() => setRemoveTarget(null)}
        >
          <p>
            Remove <strong>{removeTarget.name}</strong> from <strong>{room?.flightNumber}</strong>?
            They lose access to this room immediately. Their past activity stays on record.
          </p>
        </ThemedConfirm>
      )}
    </section>
  );
}
