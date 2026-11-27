'use client';

import { useEffect, useRef } from 'react';

/**
 * Accessible dialog. `variant="drawer"` slides in from the right (edit panels).
 * Closes on Esc and on backdrop click; locks page scroll while open.
 */
export default function Modal({ title, onClose, children, variant = 'center', busy = false }) {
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

  const drawer = variant === 'drawer';

  return (
    <div
      className={`fixed inset-0 z-50 flex bg-slate-900/40 ${drawer ? 'justify-end' : 'items-center justify-center p-4'}`}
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
        className={`overflow-y-auto bg-white shadow-xl outline-none ${
          drawer ? 'h-full w-full max-w-md p-6' : 'max-h-full w-full max-w-lg rounded-xl p-6'
        }`}
      >
        <div className="flex items-start justify-between gap-4">
          <h2 className="text-lg font-bold tracking-tight">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
            className="-mr-2 -mt-1 rounded-md px-2 py-1 text-xl leading-none text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50"
          >
            ×
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}
