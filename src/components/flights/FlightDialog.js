'use client';

import { useEffect, useRef } from 'react';
import { fontClasses } from '@/components/auth-ui/fonts';

/**
 * Themed dialog for the flights page. Same behaviour as the shared Modal:
 * closes on Esc and backdrop click, locks page scroll, restores focus.
 * Bottom sheet on phones, centred card from `sm` up.
 */
export default function FlightDialog({ title, subtitle, onClose, children, busy = false, danger = false }) {
  const panelRef = useRef(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const previous = document.activeElement;
    panelRef.current?.focus();
    const onKey = (event) => {
      if (event.key === 'Escape' && !busy) onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, [busy]);

  return (
    <div
      className={`${fontClasses} ft-dialog-back fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 backdrop-blur-sm sm:items-center sm:p-4`}
      style={{ fontFamily: 'var(--font-ft-body), ui-sans-serif, system-ui, sans-serif' }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="ft-dialog-panel flex max-h-[94dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl bg-[#fbf8f1] shadow-2xl outline-none sm:rounded-3xl"
      >
        <div
          className="ft-cp-hero flex items-start justify-between gap-4 !px-6 !py-5"
          style={danger ? { background: 'linear-gradient(135deg,#2a0910,#7f1d1d)' } : undefined}
        >
          <div>
            <h2 className="text-4xl font-semibold leading-none tracking-tight" style={{ fontFamily: 'var(--font-ft-display)' }}>
              {title}
            </h2>
            {subtitle && <p className="mt-1.5 text-sm text-slate-300">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
            className="-mr-2 -mt-1 grid h-10 w-10 place-items-center rounded-xl text-2xl leading-none text-slate-300 transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-amber-300 disabled:opacity-50"
          >
            ×
          </button>
        </div>
        <div className="overflow-y-auto p-6">{children}</div>
      </div>
    </div>
  );
}
