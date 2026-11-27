'use client';

import { useState } from 'react';
import FlightDialog from '@/components/flights/FlightDialog';
import { apiJson } from '@/lib/apiClient';

/** Add (no `template`) or edit (`template`) a checklist item. */
export default function TemplateFormModal({ template, onClose, onSaved }) {
  const editing = Boolean(template);
  const [label, setLabel] = useState(template?.label ?? '');
  const [description, setDescription] = useState(template?.description ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(event) {
    event.preventDefault();
    setError('');
    if (!label.trim()) {
      setError('Label is required');
      return;
    }
    setBusy(true);
    try {
      if (editing) {
        const patch = {};
        if (label.trim() !== template.label) patch.label = label;
        if (description.trim() !== template.description) patch.description = description;
        if (Object.keys(patch).length === 0) {
          onClose();
          return;
        }
        const data = await apiJson(`/api/checklist-templates/${template.id}`, {
          method: 'PATCH',
          json: patch,
        });
        onSaved({ template: data.template, created: false });
      } else {
        const data = await apiJson('/api/checklist-templates', {
          method: 'POST',
          json: { label, description },
        });
        onSaved({ template: data.template, created: true });
      }
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const labelClass = 'mb-1.5 block text-sm font-semibold text-slate-800';
  return (
    <FlightDialog
      title={editing ? 'Edit checklist item' : 'Add checklist item'}
      subtitle="Standard operation shown in every new flight room"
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
        <div>
          <label htmlFor="tpl-label" className={labelClass}>Label</label>
          <input
            id="tpl-label"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            maxLength={120}
            autoComplete="off"
            className="ft-input-s"
          />
          <div className="mt-1 flex justify-between text-xs text-slate-500">
            <span>What staff tick off, e.g. Refuelling</span>
            <span className="tabular-nums">{label.length}/120</span>
          </div>
        </div>
        <div>
          <label htmlFor="tpl-desc" className={labelClass}>Description (optional)</label>
          <textarea
            id="tpl-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={500}
            rows={3}
            className="ft-input-s resize-y"
          />
          <div className="mt-1 flex justify-between text-xs text-slate-500">
            <span>Shown to staff as extra guidance</span>
            <span className="tabular-nums">{description.length}/500</span>
          </div>
        </div>
        <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
          <span aria-hidden="true">ⓘ</span>
          Applies to flight rooms created from now on. Existing rooms keep their current checklist.
        </p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} disabled={busy} className="ft-btn-ghost">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="ft-btn-amber">
            {busy ? 'Saving…' : editing ? 'Save changes' : 'Add item'}
          </button>
        </div>
      </form>
    </FlightDialog>
  );
}
