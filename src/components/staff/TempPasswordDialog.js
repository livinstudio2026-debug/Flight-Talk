'use client';

import { useState } from 'react';
import FlightDialog from '@/components/flights/FlightDialog';
import Avatar from '@/components/ui/Avatar';

/** Shows a generated temporary password exactly once. */
export default function TempPasswordDialog({ title, user, temporaryPassword, onClose }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(temporaryPassword);
      setCopied(true);
    } catch {
      setCopied(false); // clipboard blocked: the password is still selectable on screen
    }
  }

  return (
    <FlightDialog title={title} subtitle="Credentials for the employee" onClose={onClose}>
      <div className="flex items-center gap-3">
        <Avatar name={user.name} />
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Employee</div>
          <div className="font-semibold">
            {user.name} · {user.employeeId}
          </div>
        </div>
      </div>
      {temporaryPassword && (
        <div className="mt-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Temporary password</div>
          <div
            data-testid="temp-password"
            className="mt-1.5 select-all rounded-2xl border-2 border-dashed border-amber-400 bg-amber-50 px-4 py-3.5 text-center font-mono text-xl tracking-widest text-slate-900"
          >
            {temporaryPassword}
          </div>
        </div>
      )}
      <p className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
        <span aria-hidden="true">ⓘ</span>
        {temporaryPassword
          ? 'This password is shown only once. Share it securely; the employee must change it at first sign-in.'
          : 'The employee must change the temporary password you set at first sign-in.'}
      </p>
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {temporaryPassword && (
          <button type="button" onClick={copy} className="ft-btn-ghost">
            {copied ? '✓ Copied' : 'Copy password'}
          </button>
        )}
        <button type="button" onClick={onClose} className="ft-btn-amber">
          Done
        </button>
      </div>
    </FlightDialog>
  );
}
