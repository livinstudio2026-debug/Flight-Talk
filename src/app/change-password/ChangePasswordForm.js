'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiJson } from '@/lib/apiClient';
import { roleHome } from '@/lib/roles';
import FloatField from '@/components/auth-ui/PasswordField';

const RULES = [
  { label: '8+ characters', test: (v) => v.length >= 8 },
  { label: 'Uppercase letter', test: (v) => /[A-Z]/.test(v) },
  { label: 'Lowercase letter', test: (v) => /[a-z]/.test(v) },
  { label: 'A number', test: (v) => /\d/.test(v) },
];
const STRENGTH = [
  { label: 'Too short', color: '#ef4444' },
  { label: 'Weak', color: '#f97316' },
  { label: 'Okay', color: '#eab308' },
  { label: 'Good', color: '#84cc16' },
  { label: 'Strong', color: '#10b981' },
];

export default function ChangePasswordForm({ role }) {
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [errorKey, setErrorKey] = useState(0);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const passed = RULES.filter((r) => r.test(newPassword)).length;
  const strength = newPassword ? STRENGTH[passed] : null;
  const mismatch = confirm.length > 0 && confirm !== newPassword;
  const matches = confirm.length > 0 && confirm === newPassword;

  function fail(message) {
    setError(message);
    setErrorKey((k) => k + 1);
  }

  async function onSubmit(event) {
    event.preventDefault();
    setError('');
    if (newPassword !== confirm) {
      fail('New password and confirmation do not match');
      return;
    }
    setBusy(true);
    try {
      await apiJson('/api/auth/change-password', {
        method: 'POST',
        json: { currentPassword, newPassword },
      });
      setDone(true);
      setTimeout(() => {
        router.replace(roleHome(role));
        router.refresh();
      }, 1200);
    } catch (err) {
      fail(err.message);
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div role="status" className="flex flex-col items-center gap-4 py-6 text-center">
        <svg viewBox="0 0 52 52" width="76" height="76" aria-hidden="true">
          <circle cx="26" cy="26" r="24" fill="none" stroke="#10b981" strokeWidth="3" strokeDasharray="151" strokeDashoffset="151">
            <animate attributeName="stroke-dashoffset" from="151" to="0" dur="0.6s" fill="freeze" />
          </circle>
          <path d="M15 27l8 8 14-16" fill="none" stroke="#10b981" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="40" strokeDashoffset="40">
            <animate attributeName="stroke-dashoffset" from="40" to="0" dur="0.4s" begin="0.5s" fill="freeze" />
          </path>
        </svg>
        <div>
          <p className="text-2xl font-semibold" style={{ fontFamily: 'var(--font-ft-display)' }}>
            Password changed
          </p>
          <p className="mt-1 text-sm leading-relaxed text-slate-600">
            Other devices have been signed out. Redirecting…
          </p>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      {error && (
        <p
          key={errorKey}
          role="alert"
          className="ft-alert flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
        >
          <span aria-hidden="true" className="mt-0.5">⚠</span>
          <span>{error}</span>
        </p>
      )}

      <FloatField
        id="current"
        label="Current password"
        type="password"
        autoComplete="current-password"
        value={currentPassword}
        onChange={(e) => setCurrentPassword(e.target.value)}
      />

      <div>
        <FloatField
          id="new"
          label="New password"
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          aria-describedby="pw-rules"
        />
        <div className="mt-3" aria-live="polite">
          <div className="flex gap-1.5" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <span
                key={i}
                className="ft-seg flex-1"
                style={strength && i < passed ? { background: strength.color } : undefined}
              />
            ))}
          </div>
          <p className="mt-1.5 h-4 text-xs font-medium text-slate-500">
            {strength ? `Strength: ${strength.label}` : '\u00A0'}
          </p>
        </div>
        <ul id="pw-rules" className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
          {RULES.map((rule) => {
            const ok = rule.test(newPassword);
            return (
              <li key={rule.label} className={`flex items-center gap-1.5 transition-colors ${ok ? 'text-emerald-700' : 'text-slate-500'}`}>
                <span
                  aria-hidden="true"
                  className={`grid h-4 w-4 place-items-center rounded-full text-[10px] font-bold transition-all ${ok ? 'scale-110 bg-emerald-500 text-white' : 'bg-slate-200 text-transparent'}`}
                >
                  ✓
                </span>
                {rule.label}
                <span className="sr-only">{ok ? ' (met)' : ' (not met)'}</span>
              </li>
            );
          })}
        </ul>
      </div>

      <div>
        <FloatField
          id="confirm"
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
        <p
          aria-live="polite"
          className={`mt-1.5 h-4 text-xs font-medium ${mismatch ? 'text-red-600' : 'text-emerald-700'}`}
        >
          {mismatch ? 'Passwords don’t match yet' : matches ? 'Passwords match' : '\u00A0'}
        </p>
      </div>

      <button type="submit" disabled={busy} className="ft-btn">
        {busy ? (
          <span className="inline-flex items-center justify-center gap-2">
            <span className="ft-takeoff" aria-hidden="true">✈</span>
            Saving…
          </span>
        ) : (
          'Change password'
        )}
      </button>
    </form>
  );
}
