'use client';

import { useState } from 'react';
import FlightDialog from '@/components/flights/FlightDialog';
import { apiJson } from '@/lib/apiClient';

/** Typed confirmation: the delete button stays off until the flight number is typed back. */
export default function DeleteArchiveModal({ room, onClose, onDeleted }) {
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const matches = typed.trim().toUpperCase() === room.flightNumber;

  async function submit(event) {
    event.preventDefault();
    if (!matches || busy) return;
    setError('');
    setBusy(true);
    try {
      await apiJson(`/api/archives/${room.id}`, {
        method: 'DELETE',
        json: { confirmFlightNumber: typed.trim() },
      });
      onDeleted(room);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <FlightDialog
      title={`Delete archive ${room.flightNumber}?`}
      subtitle="This can’t be undone from the app."
      onClose={onClose}
      busy={busy}
      danger
    >
      <form onSubmit={submit} className="space-y-5 text-sm text-slate-700">
        {error && (
          <p role="alert" className="ft-alert flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-red-800">
            <span aria-hidden="true" className="mt-0.5">⚠</span>
            <span>{error}</span>
          </p>
        )}
        <p className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 leading-relaxed text-red-900">
          <span aria-hidden="true" className="mt-0.5 text-lg">🗑</span>
          <span>
            The archived room <strong>{room.flightNumber}</strong> ({room.flightDate}) disappears from
            every list for everyone, including its chat, voice notes and checklist record. Voice
            recordings are removed from storage after 30 days. A flight with this number and date can
            then be created again.
          </span>
        </p>
        <div>
          <label htmlFor="confirm-flight" className="mb-1.5 block text-sm font-semibold text-slate-800">
            Type {room.flightNumber} to confirm
          </label>
          <div className="relative">
            <input
              id="confirm-flight"
              data-testid="confirm-flight-input"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              className="ft-input-s pr-10 uppercase"
            />
            {matches && (
              <span aria-hidden="true" className="absolute right-3 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded-full bg-emerald-500 text-xs font-bold text-white">
                ✓
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} disabled={busy} className="ft-btn-ghost">
            Cancel
          </button>
          <button type="submit" data-testid="confirm-delete" disabled={!matches || busy} className="ft-btn-danger">
            {busy ? 'Deleting…' : 'Delete archive'}
          </button>
        </div>
      </form>
    </FlightDialog>
  );
}
