'use client';

import { useState } from 'react';
import Modal from '@/components/ui/Modal';
import { ErrorBanner, dangerButton, primaryButton, secondaryButton } from '@/components/ui/Field';

/** Generic confirm dialog. `onConfirm` is async; a thrown error is shown inside the dialog. */
export default function ConfirmActionModal({
  title,
  children,
  confirmLabel,
  danger = false,
  onConfirm,
  onClose,
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function confirm() {
    setError('');
    setBusy(true);
    try {
      await onConfirm();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Modal title={title} onClose={onClose} busy={busy}>
      <div className="space-y-4 text-sm text-slate-700">
        <ErrorBanner>{error}</ErrorBanner>
        {children}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} disabled={busy} className={secondaryButton}>
          Cancel
        </button>
        <button
          type="button"
          onClick={confirm}
          disabled={busy}
          className={danger ? dangerButton : primaryButton}
        >
          {busy ? 'Working…' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
