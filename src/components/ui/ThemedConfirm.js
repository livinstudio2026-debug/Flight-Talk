'use client';

import { useState } from 'react';
import FlightDialog from '@/components/flights/FlightDialog';

/**
 * Themed twin of ConfirmActionModal (same props, same behaviour):
 * `onConfirm` is async and a thrown error is shown inside the dialog.
 */
export default function ThemedConfirm({ title, children, confirmLabel, danger = false, onConfirm, onClose }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function confirm() {
    setError('');
    setBusy(true);
    try {
      await onConfirm();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <FlightDialog title={title} onClose={onClose} busy={busy} danger={danger}>
      <div className="space-y-4 text-sm leading-relaxed text-slate-700">
        {error && (
          <p role="alert" className="ft-alert flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-red-800">
            <span aria-hidden="true" className="mt-0.5">⚠</span>
            <span>{error}</span>
          </p>
        )}
        {children}
      </div>
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={onClose} disabled={busy} className="ft-btn-ghost">
          Cancel
        </button>
        <button
          type="button"
          onClick={confirm}
          disabled={busy}
          className={danger ? 'ft-btn-danger' : 'ft-btn-dark'}
        >
          {busy ? 'Working…' : confirmLabel}
        </button>
      </div>
    </FlightDialog>
  );
}
