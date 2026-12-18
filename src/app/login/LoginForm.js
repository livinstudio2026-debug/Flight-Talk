'use client';

import { useState } from 'react';
import { roleHome } from '@/lib/roles';
import FloatField from '@/components/auth-ui/PasswordField';

export default function LoginForm({ next }) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [errorKey, setErrorKey] = useState(0);
  const [busy, setBusy] = useState(false);

  function fail(message) {
    setError(message);
    setErrorKey((k) => k + 1);
  }

  async function onSubmit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        fail(data?.error?.details?.[0]?.message ?? data?.error?.message ?? 'Sign in failed');
        setBusy(false);
        return;
      }
      const { user } = data;
      // Full page load on purpose: the new cookies are sent with a normal document request, so the
      // page never depends on a soft navigation + refresh racing each other (blank page on cold starts).
      // The button stays on "Signing in…" until the browser swaps pages.
      window.location.assign(user.mustChangePassword ? '/change-password' : (next ?? roleHome(user.role)));
    } catch {
      fail('Network error. Check your connection and try again.');
      setBusy(false);
    }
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
        id="identifier"
        label="Employee ID or email"
        autoComplete="username"
        autoCapitalize="none"
        required
        value={identifier}
        onChange={(e) => setIdentifier(e.target.value)}
      />

      <FloatField
        id="password"
        label="Password"
        type="password"
        autoComplete="current-password"
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />

      <button type="submit" disabled={busy} className="ft-btn mt-2">
        {busy ? (
          <span className="inline-flex items-center justify-center gap-2">
            <span className="ft-takeoff" aria-hidden="true">✈</span>
            Signing in…
          </span>
        ) : (
          'Sign in'
        )}
      </button>
    </form>
  );
}
