'use client';

import { useState } from 'react';
import FlightDialog from '@/components/flights/FlightDialog';
import { apiJson } from '@/lib/apiClient';
import { ROLES } from '@/models/constants';

export default function EditStaffDrawer({ user, onClose, onSaved }) {
  const [form, setForm] = useState({
    name: user.name,
    email: user.email,
    role: user.role,
    department: user.department,
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));

  async function onSubmit(event) {
    event.preventDefault();
    setError('');

    const patch = {};
    for (const key of Object.keys(form)) {
      if (form[key] !== user[key]) patch[key] = form[key];
    }
    if (Object.keys(patch).length === 0) {
      onClose();
      return;
    }

    setBusy(true);
    try {
      await apiJson(`/api/users/${user.id}`, { method: 'PATCH', json: patch });
      onSaved(user);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <FlightDialog title={`Edit ${user.name}`} subtitle={`${user.employeeId} · ${user.role}`} onClose={onClose} busy={busy}>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {error && (
          <p role="alert" className="ft-alert flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
            <span aria-hidden="true" className="mt-0.5">⚠</span>
            <span>{error}</span>
          </p>
        )}
        <div>
          <label htmlFor="edit-employee" className="mb-1.5 block text-sm font-semibold text-slate-800">Employee ID</label>
          <input id="edit-employee" value={user.employeeId} disabled className="ft-input-s" />
          <p className="mt-1 text-xs text-slate-500">Employee IDs cannot be changed.</p>
        </div>
        <div>
          <label htmlFor="edit-name" className="mb-1.5 block text-sm font-semibold text-slate-800">Full name</label>
          <input id="edit-name" value={form.name} onChange={set('name')} autoComplete="off" className="ft-input-s" />
        </div>
        <div>
          <label htmlFor="edit-email" className="mb-1.5 block text-sm font-semibold text-slate-800">Email</label>
          <input id="edit-email" type="email" value={form.email} onChange={set('email')} autoCapitalize="none" autoComplete="off" className="ft-input-s" />
        </div>
        <div>
          <label htmlFor="edit-role" className="mb-1.5 block text-sm font-semibold text-slate-800">Role</label>
          <select id="edit-role" value={form.role} onChange={set('role')} className="ft-select !py-2.5">
            <option value={ROLES.STAFF}>Staff</option>
            <option value={ROLES.SUPERVISOR}>Supervisor</option>
            <option value={ROLES.MANAGER}>Manager</option>
          </select>
        </div>
        <div>
          <label htmlFor="edit-department" className="mb-1.5 block text-sm font-semibold text-slate-800">Department</label>
          <input id="edit-department" value={form.department} onChange={set('department')} className="ft-input-s" />
        </div>
        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} disabled={busy} className="ft-btn-ghost">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="ft-btn-amber">
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>
    </FlightDialog>
  );
}
