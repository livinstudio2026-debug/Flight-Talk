'use client';

import { useState } from 'react';
import FlightDialog from '@/components/flights/FlightDialog';
import { apiJson } from '@/lib/apiClient';
import { ROLES } from '@/models/constants';

const EMPTY = {
  name: '',
  employeeId: '',
  email: '',
  role: ROLES.STAFF,
  department: '',
  temporaryPassword: '',
};

export default function AddStaffModal({ onClose, onCreated }) {
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));

  async function onSubmit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const body = {
        name: form.name,
        employeeId: form.employeeId,
        email: form.email,
        role: form.role,
        department: form.department,
        ...(form.temporaryPassword ? { temporaryPassword: form.temporaryPassword } : {}),
      };
      const data = await apiJson('/api/users', { method: 'POST', json: body });
      onCreated(data);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <FlightDialog title="Add staff" subtitle="Create a new account" onClose={onClose} busy={busy}>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {error && (
          <p role="alert" className="ft-alert flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
            <span aria-hidden="true" className="mt-0.5">⚠</span>
            <span>{error}</span>
          </p>
        )}
        <div>
          <label htmlFor="add-name" className="mb-1.5 block text-sm font-semibold text-slate-800">Full name</label>
          <input id="add-name" value={form.name} onChange={set('name')} autoComplete="off" className="ft-input-s" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="add-employee" className="mb-1.5 block text-sm font-semibold text-slate-800">Employee ID</label>
          <input id="add-employee" value={form.employeeId} onChange={set('employeeId')} autoCapitalize="characters" autoComplete="off" className="ft-input-s uppercase" />
        </div>
        <div>
          <label htmlFor="add-role" className="mb-1.5 block text-sm font-semibold text-slate-800">Role</label>
          <select id="add-role" value={form.role} onChange={set('role')} className="ft-select !py-2.5">
            <option value={ROLES.STAFF}>Staff</option>
            <option value={ROLES.SUPERVISOR}>Supervisor</option>
            <option value={ROLES.MANAGER}>Manager</option>
          </select>
        </div>
        </div>
        <div>
          <label htmlFor="add-email" className="mb-1.5 block text-sm font-semibold text-slate-800">Email</label>
          <input id="add-email" type="email" value={form.email} onChange={set('email')} autoCapitalize="none" autoComplete="off" className="ft-input-s" />
        </div>
        <div>
          <label htmlFor="add-department" className="mb-1.5 block text-sm font-semibold text-slate-800">Department (optional)</label>
          <input id="add-department" value={form.department} onChange={set('department')} className="ft-input-s" />
        </div>
        <div>
          <label htmlFor="add-password" className="mb-1.5 block text-sm font-semibold text-slate-800">Temporary password (optional)</label>
          <input id="add-password" value={form.temporaryPassword} onChange={set('temporaryPassword')} autoComplete="off" className="ft-input-s font-mono" />
          <p className="mt-1 text-xs text-slate-500">Leave blank to generate one. 8+ characters with upper-case, lower-case and a number.</p>
        </div>
        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} disabled={busy} className="ft-btn-ghost">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="ft-btn-amber">
            {busy ? 'Creating…' : 'Create account'}
          </button>
        </div>
      </form>
    </FlightDialog>
  );
}
