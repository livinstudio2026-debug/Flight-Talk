'use client';

import { useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { apiJson } from '@/lib/apiClient';
import { ErrorBanner } from '@/components/ui/Field';
import UndoModal from './UndoModal';

const timeOf = (iso) =>
  new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const fullOf = (iso) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'medium' });

/**
 * Click-to-complete checklist. Pending items are grey, done items green with who and when.
 * `items` is owned by the parent; `onChange(item)` swaps in a fresh copy from the server.
 */
export default function ChecklistPanel({ roomId, items, readOnly, onChange }) {
  const { user } = useAuth();
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [undoItem, setUndoItem] = useState(null);

  const done = items.filter((i) => i.status === 'DONE').length;
  const pct = items.length === 0 ? 0 : Math.round((done / items.length) * 100);
  const isManager = user.role === 'MANAGER';

  async function complete(item) {
    setError('');
    setBusyId(item.id);
    try {
      const data = await apiJson(`/api/rooms/${roomId}/checklist/${item.id}/complete`, {
        method: 'POST',
      });
      onChange(data.item);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  const R = 26;
  const C = 2 * Math.PI * R;
  const allDone = items.length > 0 && done === items.length;

  return (
    <div className="ft-panel" style={{ '--ft-stripe': allDone ? 'linear-gradient(90deg,#10b981,#34d399)' : 'linear-gradient(90deg,#ffb224,#f97316)' }}>
      <div className="flex items-center gap-4 px-4 pb-3 pt-6">
        <div className="relative h-16 w-16 shrink-0">
          <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90" aria-hidden="true">
            <circle cx="32" cy="32" r={R} fill="none" stroke="rgba(16,26,44,0.1)" strokeWidth="7" />
            <circle
              cx="32"
              cy="32"
              r={R}
              fill="none"
              stroke={allDone ? '#10b981' : '#ffb224'}
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={C}
              strokeDashoffset={C * (1 - pct / 100)}
              className="ft-ring-arc"
            />
          </svg>
          <span className="absolute inset-0 grid place-items-center text-sm font-bold tabular-nums">{pct}%</span>
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-3xl font-semibold leading-none" style={{ fontFamily: 'var(--font-ft-display)' }}>
            Checklist
          </h2>
          <span data-testid="progress" className="mt-1 block text-sm font-semibold text-slate-600">
            {done}/{items.length}
          </span>
        </div>
        {allDone && (
          <span className="ft-stamp text-sm text-emerald-600" aria-label="All done">
            DONE
          </span>
        )}
      </div>

      <div className="px-4 empty:hidden">
        <ErrorBanner>{error}</ErrorBanner>
      </div>

      <ul className="space-y-2 p-4 pt-2">
        {items.map((item) => {
          const isDone = item.status === 'DONE';
          if (isDone) {
            return (
              <li
                key={item.id}
                data-testid={`item-${item.label}`}
                data-status="DONE"
                className="ft-item-done flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-3 py-2.5"
              >
                <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-emerald-500 text-white">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                    <path className="ft-tick" d="m5 12.5 4.5 4.5L19 7.5" />
                  </svg>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-emerald-950">{item.label}</span>
                  <span
                    className="block text-xs text-emerald-800"
                    title={item.completedAt ? fullOf(item.completedAt) : undefined}
                  >
                    Completed by {item.completedBy?.name ?? 'unknown'}
                    {item.completedAt ? ` · ${timeOf(item.completedAt)}` : ''}
                  </span>
                </span>
                {isManager && !readOnly && (
                  <button
                    type="button"
                    onClick={() => setUndoItem(item)}
                    className="rounded-[10px] px-2.5 py-1 text-sm font-semibold text-red-700 transition hover:bg-red-100 active:scale-95 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-red-300"
                  >
                    Undo
                  </button>
                )}
              </li>
            );
          }
          return (
            <li key={item.id} data-testid={`item-${item.label}`} data-status="PENDING">
              <button
                type="button"
                disabled={readOnly || busyId === item.id}
                onClick={() => complete(item)}
                className="ft-pending-item flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white px-3 py-3 text-left text-slate-800 disabled:cursor-not-allowed disabled:opacity-70"
              >
                <span aria-hidden="true" className="h-7 w-7 shrink-0 rounded-full border-2 border-slate-300" />
                <span className="flex-1 font-semibold">{item.label}</span>
                {!readOnly && (
                  <span className="text-xs text-slate-500">
                    {busyId === item.id ? 'Saving…' : 'Tap to mark done'}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {items.length === 0 && (
        <p className="px-4 pb-6 text-center text-sm text-slate-500">This room has no checklist items.</p>
      )}

      {undoItem && (
        <UndoModal
          roomId={roomId}
          item={undoItem}
          onClose={() => setUndoItem(null)}
          onDone={(fresh) => {
            setUndoItem(null);
            onChange(fresh);
          }}
        />
      )}
    </div>
  );
}
