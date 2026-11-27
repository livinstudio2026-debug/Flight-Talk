'use client';

import { useEffect, useState } from 'react';

/**
 * A photo in the chat: small version inside the bubble, full size in a viewer when tapped.
 * While it is still uploading (no id yet) it shows the local preview.
 */
export default function ImageBubble({ message, sending, failed }) {
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(false);
  const pending = !message.id;
  const thumb = pending ? message.previewUrl : `/api/media/${message.id}?size=thumb`;
  const full = pending ? message.previewUrl : `/api/media/${message.id}`;
  const ratio = message.imageWidth && message.imageHeight ? `${message.imageWidth} / ${message.imageHeight}` : '4 / 3';

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  if (broken || !thumb) {
    return (
      <div className="w-48 rounded-2xl bg-slate-100 px-3 py-6 text-center text-xs text-slate-500">
        Photo unavailable
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        data-testid="image-open"
        onClick={() => setOpen(true)}
        aria-label="Open photo"
        className={`block w-64 max-w-full overflow-hidden rounded-2xl bg-slate-200 shadow-md transition hover:scale-[1.02] hover:shadow-lg ${sending ? 'opacity-60' : ''} ${
          failed ? 'ring-2 ring-red-400' : ''
        }`}
        style={{ aspectRatio: ratio }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- signed redirect, not optimisable by next/image */}
        <img
          src={thumb}
          alt="Photo sent in chat"
          data-testid="chat-image"
          loading="lazy"
          onError={() => setBroken(true)}
          className="h-full w-full object-cover"
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Photo"
          data-testid="image-viewer"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm"
        >
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close photo"
            className="absolute right-4 top-4 rounded-full bg-white/15 px-4 py-1.5 text-sm font-semibold text-white transition hover:bg-white/25"
          >
            Close ✕
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={full}
            alt="Photo sent in chat"
            onClick={(event) => event.stopPropagation()}
            className="max-h-full max-w-full rounded-2xl object-contain shadow-2xl"
          />
        </div>
      )}
    </>
  );
}
