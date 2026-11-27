'use client';

import { useState } from 'react';
import FlightDialog from './FlightDialog';
import { apiJson } from '@/lib/apiClient';

function Field({ id, label, hint, children }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-slate-800">
        {label}
      </label>
      {children}
      {hint && <p className="mt-1.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

const inputClass = 'ft-input-s';

const pad = (n) => String(n).padStart(2, '0');

/** ISO instant -> value for <input type="datetime-local"> in the viewer's time zone. */
function toLocalInput(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Create (no `room`) or edit (`room`) a flight room. */
export default function RoomFormModal({ room, onClose, onSaved }) {
  const editing = Boolean(room);
  const [form, setForm] = useState({
    flightNumber: room?.flightNumber ?? '',
    flightDate: room?.flightDate ?? todayLocal(),
    origin: room?.origin ?? '',
    destination: room?.destination ?? '',
    scheduledDeparture: room ? toLocalInput(room.scheduledDeparture) : '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));

  async function onSubmit(event) {
    event.preventDefault();
    setError('');

    if (!form.scheduledDeparture || Number.isNaN(new Date(form.scheduledDeparture).getTime())) {
      setError('Choose the scheduled departure date and time');
      return;
    }
    const body = {
      flightNumber: form.flightNumber,
      flightDate: form.flightDate,
      origin: form.origin,
      destination: form.destination,
      scheduledDeparture: new Date(form.scheduledDeparture).toISOString(),
    };

    setBusy(true);
    try {
      if (editing) {
        // Send only what changed (values normalised the same way the server does).
        const before = {
          flightNumber: room.flightNumber,
          flightDate: room.flightDate,
          origin: room.origin,
          destination: room.destination,
          scheduledDeparture: new Date(room.scheduledDeparture).toISOString(),
        };
        const norm = (key, value) =>
          key === 'scheduledDeparture' || key === 'flightDate' ? value : value.trim().toUpperCase();
        const patch = {};
        for (const key of Object.keys(body)) {
          if (norm(key, body[key]) !== before[key]) patch[key] = body[key];
        }
        if (Object.keys(patch).length === 0) {
          onClose();
          return;
        }
        const data = await apiJson(`/api/rooms/${room.id}`, { method: 'PATCH', json: patch });
        onSaved({ room: data.room, created: false });
      } else {
        const data = await apiJson('/api/rooms', { method: 'POST', json: body });
        onSaved({ room: data.room, created: true, checklistItems: data.checklistItems });
      }
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <FlightDialog
      title={editing ? `Edit ${room.flightNumber}` : 'Create flight room'}
      subtitle={editing ? 'Update the details for this turnaround.' : 'One room per turnaround.'}
      onClose={onClose}
      busy={busy}
    >
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        {error && (
          <p role="alert" className="ft-alert flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
            <span aria-hidden="true" className="mt-0.5">⚠</span>
            <span>{error}</span>
          </p>
        )}
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="room-number" label="Flight number" hint="e.g. SA849">
            <input
              id="room-number"
              value={form.flightNumber}
              onChange={set('flightNumber')}
              autoCapitalize="characters"
              autoComplete="off"
              className={`${inputClass} uppercase`}
            />
          </Field>
          <Field id="room-date" label="Flight date">
            <input
              id="room-date"
              type="date"
              value={form.flightDate}
              onChange={set('flightDate')}
              className={inputClass}
            />
          </Field>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="room-origin" label="Origin (optional)" hint="Airport code, e.g. CJB">
            <input
              id="room-origin"
              value={form.origin}
              onChange={set('origin')}
              maxLength={4}
              autoComplete="off"
              className={`${inputClass} uppercase`}
            />
          </Field>
          <Field id="room-destination" label="Destination (optional)" hint="Airport code, e.g. DXB">
            <input
              id="room-destination"
              value={form.destination}
              onChange={set('destination')}
              maxLength={4}
              autoComplete="off"
              className={`${inputClass} uppercase`}
            />
          </Field>
        </div>
        <Field id="room-departure" label="Scheduled departure" hint="Your local time">
          <input
            id="room-departure"
            type="datetime-local"
            value={form.scheduledDeparture}
            onChange={set('scheduledDeparture')}
            className={inputClass}
          />
        </Field>
        {!editing && (
          <p className="rounded-xl border border-dashed border-slate-300 bg-white/70 px-3.5 py-2.5 text-xs leading-relaxed text-slate-600">
            The current standard checklist is copied into the new room. Later template changes do
            not affect it.
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} disabled={busy} className="ft-btn-ghost">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="ft-btn-dark">
            {busy ? 'Saving…' : editing ? 'Save changes' : 'Create room'}
          </button>
        </div>
      </form>
    </FlightDialog>
  );
}
