'use client';

import { useState } from 'react';

function EyeIcon({ off }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {off && <path d="M4 4l16 16" />}
    </svg>
  );
}

/** Floating-label input. Pass `type="password"` to get the show/hide toggle. */
export default function FloatField({ id, label, type = 'text', value, onChange, ...rest }) {
  const [reveal, setReveal] = useState(false);
  const isPassword = type === 'password';
  return (
    <div className="ft-field">
      <input
        id={id}
        name={id}
        type={isPassword && reveal ? 'text' : type}
        value={value}
        onChange={onChange}
        placeholder=" "
        className="ft-input"
        style={isPassword ? { paddingRight: '3rem' } : undefined}
        {...rest}
      />
      <label htmlFor={id} className="ft-label">
        {label}
      </label>
      {isPassword && (
        <button
          type="button"
          onClick={() => setReveal((v) => !v)}
          aria-label={reveal ? 'Hide password' : 'Show password'}
          aria-pressed={reveal}
          className="ft-eye absolute inset-y-0 right-0 grid w-12 place-items-center rounded-r-xl text-slate-500 transition hover:text-slate-900"
        >
          <EyeIcon off={reveal} />
        </button>
      )}
    </div>
  );
}
