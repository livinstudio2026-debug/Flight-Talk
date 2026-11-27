'use client';

import { MAX_VOICE_SECONDS } from '@/hooks/useVoiceRecorder';
import { formatClock } from '@/lib/format';

export function MicButton({ onClick, disabled }) {
  return (
    <button
      type="button"
      data-testid="voice-start"
      aria-label="Record a voice note"
      title="Record a voice note"
      onClick={onClick}
      disabled={disabled}
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-300 text-slate-700 transition hover:border-amber-400 hover:bg-amber-50 active:scale-90 disabled:opacity-50"
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0" />
        <path d="M12 18v3" />
      </svg>
    </button>
  );
}

export default function VoiceRecorderBar({ recorder, onSend }) {
  const { state, elapsed, recording } = recorder;

  if (state === 'requesting') {
    return (
      <div className="flex h-10 items-center gap-2 text-sm text-slate-600" role="status">
        Waiting for microphone permission…
        <button type="button" onClick={recorder.cancel} className="ml-auto text-sm underline">
          Cancel
        </button>
      </div>
    );
  }

  if (state === 'recording') {
    return (
      <div data-testid="voice-recording" className="flex h-10 items-center gap-3">
        <span className="ft-pulse h-3 w-3 shrink-0 rounded-full bg-red-600 text-red-600/60" aria-hidden="true" />
        <span role="timer" aria-label="Recording time" className="text-sm font-medium tabular-nums">
          {formatClock(elapsed)} / {formatClock(MAX_VOICE_SECONDS)}
        </span>
        <button
          type="button"
          data-testid="voice-cancel"
          onClick={recorder.cancel}
          className="ml-auto rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          Cancel
        </button>
        <button
          type="button"
          data-testid="voice-stop"
          onClick={recorder.stop}
          className="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700 active:scale-95"
        >
          Stop
        </button>
      </div>
    );
  }

  if (state === 'preview' && recording) {
    return (
      <div data-testid="voice-preview" className="flex flex-wrap items-center gap-2">
        <audio src={recording.url} controls preload="metadata" className="h-10 min-w-0 flex-1" />
        <span className="text-xs tabular-nums text-slate-500">{formatClock(Math.round(recording.duration))}</span>
        <button
          type="button"
          data-testid="voice-discard"
          onClick={recorder.reset}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          Discard
        </button>
        <button
          type="button"
          data-testid="voice-send"
          onClick={() => {
            onSend(recording);
            recorder.reset();
          }}
          className="rounded-xl bg-[#ffb224] px-4 py-2 text-sm font-semibold text-[#101a2c] transition hover:bg-[#ffc14d] active:scale-95"
        >
          Send
        </button>
      </div>
    );
  }

  return null;
}
