'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { apiJson } from '@/lib/apiClient';
import { EVENTS, MONITOR_CHANNEL } from '@/lib/pusher/channels';
import { usePusherChannel } from '@/hooks/usePusherChannel';
import { ErrorBanner } from '@/components/ui/Field';
import MessageBubble from '@/components/chat/MessageBubble';
import { fontClasses } from '@/components/auth-ui/fonts';
import { dayKey, dayLabel, fullTimeOf, initials, timeOf } from '@/lib/format';
import DeleteArchiveModal from './DeleteArchiveModal';

const DISPLAY = { fontFamily: 'var(--font-ft-display)' };
const BODY = { fontFamily: 'var(--font-ft-body), ui-sans-serif, system-ui, sans-serif' };
const ROLE_LABEL = { MANAGER: 'Manager', SUPERVISOR: 'Supervisor', STAFF: 'Staff' };
const stamp = (iso) =>
  iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—';

function BackLink() {
  return (
    <Link
      href="/archives"
      className="inline-flex w-fit items-center gap-1.5 rounded-lg text-sm font-semibold text-slate-700 transition hover:text-slate-950 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
    >
      ← Archives
    </Link>
  );
}

function Panel({ title, aside, tone = 'plain', testId, children }) {
  const tones = {
    plain: 'ft-tile',
    amber: 'rounded-[20px] border border-amber-300 bg-gradient-to-br from-amber-50 to-amber-100',
  };
  return (
    <div className={`${tones[tone]} overflow-hidden`} data-testid={testId}>
      <h2
        className={`flex items-baseline justify-between gap-2 border-b px-5 py-3.5 text-2xl font-semibold ${tone === 'amber' ? 'border-amber-200 text-amber-950' : 'border-slate-100'}`}
        style={DISPLAY}
      >
        <span>{title}</span>
        {aside && <span className="text-lg font-medium text-slate-500">{aside}</span>}
      </h2>
      {children}
    </div>
  );
}

function Chip({ children }) {
  return <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-sm font-medium text-slate-100">{children}</span>;
}

/** Read-only record of one archived flight. No input boxes, no tick buttons: nothing can change. */
export default function ArchiveViewer({ roomId }) {
  const { user } = useAuth();
  const router = useRouter();
  const [state, setState] = useState({ data: null, error: '' });
  const [messages, setMessages] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiJson(`/api/archives/${roomId}`)
      .then((data) => {
        if (cancelled) return;
        setState({ data, error: '' });
        setMessages(data.messages);
        setHasMore(data.hasMoreMessages);
      })
      .catch((err) => {
        if (!cancelled) setState({ data: null, error: err.message });
      });
    return () => {
      cancelled = true;
    };
  }, [roomId]);

  // Another manager deleted this archive while it is open.
  usePusherChannel(MONITOR_CHANNEL, {
    handlers: {
      [EVENTS.ROOM_DELETED]: (event) => {
        if (event?.roomId === roomId) setGone(true);
      },
    },
  });

  const loadOlder = useCallback(async () => {
    if (messages.length === 0) return;
    setLoadingOlder(true);
    setOlderError('');
    try {
      const page = await apiJson(`/api/archives/${roomId}/messages?before=${messages[0].id}&limit=50`);
      setMessages((cur) => {
        const known = new Set(cur.map((m) => m.id));
        return [...page.messages.filter((m) => !known.has(m.id)), ...cur];
      });
      setHasMore(page.hasMore);
    } catch (err) {
      setOlderError(err.message);
    } finally {
      setLoadingOlder(false);
    }
  }, [roomId, messages]);

  if (gone) {
    return (
      <section className={`${fontClasses} flex flex-col gap-4`} style={BODY}>
        <BackLink />
        <div role="alert" data-testid="archive-gone" className="ft-pass-in flex items-start gap-3 rounded-3xl border border-amber-300 bg-amber-50 px-5 py-4 text-amber-950">
          <span aria-hidden="true" className="mt-0.5 text-xl">🗑</span>
          <div>
            <p className="text-3xl font-semibold" style={DISPLAY}>This archive was deleted.</p>
            <p className="mt-1 text-sm">Another manager removed it while you had it open.</p>
          </div>
        </div>
      </section>
    );
  }

  const data = state.data;
  if (!data) {
    return (
      <section className={`${fontClasses} flex flex-col gap-4`} style={BODY}>
        <BackLink />
        <ErrorBanner>{state.error}</ErrorBanner>
        {!state.error && (
          <>
            <p className="sr-only" role="status">Loading…</p>
            <div className="ft-band px-6 py-10" aria-hidden="true">
              <div className="ft-skel !bg-white/10 h-12 w-48" />
              <div className="ft-skel !bg-white/10 mt-4 h-5 w-2/3 max-w-md" />
            </div>
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]" aria-hidden="true">
              <div className="ft-tile space-y-4 p-5">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className={`ft-skel h-12 ${i % 2 ? 'w-2/3' : 'w-1/2'}`} />
                ))}
              </div>
              <div className="ft-tile space-y-3 p-5">
                {[0, 1, 2, 3, 4].map((i) => (
                  <div key={i} className="ft-skel h-8 w-full" />
                ))}
              </div>
            </div>
          </>
        )}
      </section>
    );
  }

  const { room, archivedBy, members, checklist, undos, counts } = data;
  const pct = checklist.summary.total === 0 ? 0 : Math.round((checklist.summary.done / checklist.summary.total) * 100);

  return (
    <section className={`${fontClasses} flex flex-col gap-5`} style={BODY} data-testid="archive-viewer">
      <BackLink />

      <div className="ft-band ft-pass-in px-6 pb-9 pt-7 sm:px-9 sm:pt-9">
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div className="min-w-0">
            <h1 className="flex flex-wrap items-center gap-x-5 gap-y-2 text-6xl font-semibold leading-none tracking-tight sm:text-7xl" style={DISPLAY}>
              {room.flightNumber}
              <span className="ft-stamp -mt-1 text-xl text-amber-300 sm:text-2xl" style={BODY}>
                ARCHIVED
              </span>
            </h1>
            {(room.origin || room.destination) && (
              <p className="mt-4 flex items-center gap-3 text-4xl font-semibold" style={DISPLAY}>
                {room.origin || '—'}
                <span aria-hidden="true" className="text-xl text-amber-300">✈</span>
                {room.destination || '—'}
                <span className="sr-only">
                  from {room.origin || 'unknown'} to {room.destination || 'unknown'}
                </span>
              </p>
            )}
            <p className="mt-3 text-base text-slate-300">
              {room.flightDate} · departure {stamp(room.scheduledDeparture)}
            </p>
            <p className="mt-1 text-base text-slate-300">
              Archived {stamp(room.archivedAt)}
              {archivedBy ? ` by ${archivedBy.name}` : ''} · {checklist.summary.done}/
              {checklist.summary.total} operations done · {counts.messages}{' '}
              {counts.messages === 1 ? 'message' : 'messages'}
              {counts.voice > 0 || counts.images > 0
                ? ` (${[counts.voice > 0 && `${counts.voice} voice`, counts.images > 0 && `${counts.images} ${counts.images === 1 ? 'photo' : 'photos'}`].filter(Boolean).join(', ')})`
                : ''}
            </p>
            <div className="mt-5 flex flex-wrap gap-2" aria-hidden="true">
              <Chip>✓ {pct}% complete</Chip>
              <Chip>💬 {counts.messages}</Chip>
              {counts.voice > 0 && <Chip>🎤 {counts.voice}</Chip>}
              {counts.images > 0 && <Chip>📷 {counts.images}</Chip>}
              <Chip>👥 {members.length}</Chip>
            </div>
          </div>
          {user.role === 'MANAGER' && (
            <button type="button" onClick={() => setDeleting(true)} className="ft-btn-danger">
              Delete archive
            </button>
          )}
        </div>
      </div>

      <p className="ft-rise flex items-center gap-2.5 rounded-2xl border border-dashed border-slate-300 bg-white/70 px-4 py-3 text-sm text-slate-700" style={{ '--ft-d': '150ms' }}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
          <rect x="5" y="11" width="14" height="9" rx="2" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
        Read-only record. Nothing here can be changed.
      </p>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="ft-tile ft-rise min-w-0 overflow-hidden" style={{ '--ft-d': '220ms' }}>
          <h2 className="border-b border-slate-100 px-5 py-3.5 text-2xl font-semibold" style={DISPLAY}>
            Chat history
          </h2>
          <div className="space-y-3 bg-slate-50/60 p-4 sm:p-5" data-testid="archive-messages">
            {hasMore && (
              <div className="text-center">
                <button type="button" onClick={loadOlder} disabled={loadingOlder} className="ft-btn-ghost">
                  {loadingOlder ? 'Loading…' : 'Load earlier messages'}
                </button>
                {olderError && (
                  <p role="alert" className="mt-2 text-sm text-red-700">
                    {olderError}
                  </p>
                )}
              </div>
            )}
            {messages.length === 0 && (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <span className="text-3xl" aria-hidden="true">💬</span>
                <p className="text-sm text-slate-500">No messages were sent in this room.</p>
              </div>
            )}
            {messages.map((message, index) => {
              const divider =
                index === 0 || dayKey(message.createdAt) !== dayKey(messages[index - 1].createdAt);
              return (
                <div key={message.id} className="space-y-3">
                  {divider && (
                    <div className="flex items-center gap-3 py-1">
                      <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
                      <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-slate-500 shadow-sm ring-1 ring-slate-200">
                        {dayLabel(message.createdAt)}
                      </span>
                      <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
                    </div>
                  )}
                  {/* own=false: a record reads the same for everyone, all on the left. */}
                  <MessageBubble message={message} own={false} />
                </div>
              );
            })}
          </div>
        </div>

        <aside className="space-y-4">
          <div className="ft-rise" style={{ '--ft-d': '300ms' }}>
            <Panel title="Checklist record" aside={`${checklist.summary.done}/${checklist.summary.total}`} testId="archive-checklist">
              <div className="border-b border-slate-100 px-5 py-3">
                <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${pct}%`, background: pct === 100 ? 'linear-gradient(90deg,#10b981,#34d399)' : 'linear-gradient(90deg,#f59e0b,#fb7185)' }}
                  />
                </div>
              </div>
              <ul className="ft-timeline py-1">
                {checklist.items.map((item) => (
                  <li key={item.id} className="relative px-5 py-2.5 text-sm">
                    {item.status === 'DONE' ? (
                      <div className="flex items-start gap-3">
                        <span aria-hidden="true" className="relative z-10 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-500 text-xs font-bold text-white">✓</span>
                        <div>
                          <div className="font-semibold text-slate-900">{item.label}</div>
                          <div className="text-xs text-slate-600">
                            Completed by {item.completedBy?.name ?? 'Unknown'} ·{' '}
                            <time dateTime={item.completedAt} title={fullTimeOf(item.completedAt)}>
                              {timeOf(item.completedAt)}
                            </time>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start gap-3 text-slate-500">
                        <span aria-hidden="true" className="relative z-10 mt-0.5 h-5 w-5 shrink-0 rounded-full border-2 border-slate-300 bg-white" />
                        <div>
                          <div>{item.label}</div>
                          <div className="text-xs">Not completed</div>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
                {checklist.items.length === 0 && (
                  <li className="px-5 py-3 text-sm text-slate-500">This room had no checklist.</li>
                )}
              </ul>
            </Panel>
          </div>

          {undos.length > 0 && (
            <div className="ft-rise" style={{ '--ft-d': '380ms' }}>
              <Panel title="Manager corrections" tone="amber" testId="archive-undos">
                <ul className="divide-y divide-amber-200/70">
                  {undos.map((u) => (
                    <li key={u.id} className="px-5 py-3 text-sm text-amber-950">
                      <div className="font-semibold">{u.label}</div>
                      <div className="text-xs">
                        Reset by {u.undoneBy?.name ?? 'a manager'} · {stamp(u.undoneAt)}
                      </div>
                      <div className="mt-1 text-xs">Reason: {u.reason}</div>
                    </li>
                  ))}
                </ul>
              </Panel>
            </div>
          )}

          <div className="ft-rise" style={{ '--ft-d': '460ms' }}>
            <Panel title="Team" aside={members.length} testId="archive-team">
              <ul className="divide-y divide-slate-100">
                {members.map((m) => (
                  <li key={m.userId} className="flex items-start gap-3 px-5 py-3 text-sm">
                    <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-900 text-xs font-bold text-amber-300">
                      {initials(m.name)}
                    </span>
                    <div className="min-w-0">
                      <div className="font-semibold">
                        {m.name}{' '}
                        <span className="font-normal text-slate-500">
                          {m.employeeId} · {ROLE_LABEL[m.role] ?? m.role}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500">
                        Added {stamp(m.assignedAt)}
                        {m.assignedBy ? ` by ${m.assignedBy}` : ''}
                        {m.removedAt ? ` · removed ${stamp(m.removedAt)}` : ''}
                      </div>
                    </div>
                  </li>
                ))}
                {members.length === 0 && (
                  <li className="px-5 py-3 text-sm text-slate-500">Nobody was assigned.</li>
                )}
              </ul>
            </Panel>
          </div>
        </aside>
      </div>

      {deleting && (
        <DeleteArchiveModal
          room={room}
          onClose={() => setDeleting(false)}
          onDeleted={() => router.push('/archives')}
        />
      )}
    </section>
  );
}
