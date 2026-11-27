'use client';

import { useState } from 'react';
import FlightDialog from '@/components/flights/FlightDialog';
import { apiJson } from '@/lib/apiClient';

/** Manager undo: a reason is required and is kept in the audit log. */
export default function UndoModal({ roomId, item, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(event) {
    event.preventDefault();
    setError('');
    if (reason.trim().length < 3) {
      setError('Give a short reason (at least 3 characters)');
      return;
    }
    setBusy(true);
    try {
      const data = await apiJson(`/api/rooms/${roomId}/checklist/${item.id}/undo`, {
        method: 'POST',
        json: { reason },
      });
      onDone(data.item);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <FlightDialog title="Undo completed item" subtitle={item.label} onClose={onClose} busy={busy} danger>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {error && (
          <p role="alert" className="ft-alert flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
            <span aria-hidden="true" className="mt-0.5">⚠</span>
            <span>{error}</span>
          </p>
        )}
        <p className="text-sm leading-relaxed text-slate-700">
          Reset <strong>{item.label}</strong> to pending? It was completed by{' '}
          <strong>{item.completedBy?.name ?? 'someone'}</strong>. This is recorded in the audit log.
        </p>
        <div>
          <label htmlFor="undo-reason" className="mb-1.5 block text-sm font-semibold text-slate-800">Reason</label>
          <textarea
            id="undo-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={300}
            rows={3}
            className="ft-input-s resize-y"
          />
          <div className="mt-1 flex justify-between text-xs text-slate-500">
            <span>e.g. Ticked by mistake</span>
            <span className="tabular-nums">{reason.length}/300</span>
          </div>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} disabled={busy} className="ft-btn-ghost">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="ft-btn-danger">
            {busy ? 'Working…' : 'Undo item'}
          </button>
        </div>
      </form>
    </FlightDialog>
  );
}
