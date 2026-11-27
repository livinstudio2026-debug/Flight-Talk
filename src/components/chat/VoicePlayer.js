'use client';

import { useEffect, useRef, useState } from 'react';
import { formatClock } from '@/lib/format';

let currentlyPlaying = null;

export default function VoicePlayer({ message, own }) {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [failed, setFailed] = useState(false);
  const total = message.audioDuration ?? 0;
  const pending = !message.id;
  const ready = !pending && message.status !== 'failed';

  useEffect(
    () => () => {
      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        if (currentlyPlaying === audio) currentlyPlaying = null;
      }
    },
    [],
  );

  function toggle() {
    const audio = audioRef.current;
    if (!audio || !ready) return;
    if (!audio.paused) {
      audio.pause();
      return;
    }
    if (currentlyPlaying && currentlyPlaying !== audio) currentlyPlaying.pause();
    currentlyPlaying = audio;
    setFailed(false);
    if (failed || !audio.getAttribute('src')) audio.src = `/api/media/${message.id}`;
    audio.play().catch(() => setFailed(true));
  }

  function seek(event) {
    const audio = audioRef.current;
    const value = Number(event.target.value);
    setPosition(value);
    if (audio && audio.getAttribute('src')) audio.currentTime = value;
  }

  const trackMax = Math.max(total, 1);
  const tone = own
    ? 'bg-[#101a2c] text-white shadow-md shadow-slate-900/20'
    : 'border border-slate-200 bg-white text-slate-900 shadow-sm';

  return (
    <div data-testid="voice-player" className={`flex w-64 max-w-full items-center gap-3 rounded-2xl px-3 py-2 ${tone}`}>
      <button
        type="button"
        data-testid="voice-play"
        onClick={toggle}
        disabled={!ready}
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition active:scale-90 disabled:opacity-50 ${
          own ? 'bg-[#ffb224] text-[#101a2c]' : 'bg-[#101a2c] text-white'
        }`}
      >
        {playing ? (
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
            <rect x="6" y="5" width="4" height="14" rx="1" />
            <rect x="14" y="5" width="4" height="14" rx="1" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
            <path d="M8 5v14l11-7z" />
          </svg>
        )}
      </button>
      <div className="min-w-0 flex-1">
        <input
          type="range"
          min={0}
          max={trackMax}
          step={0.1}
          value={Math.min(position, trackMax)}
          onChange={seek}
          disabled={!ready}
          aria-label="Voice note position"
          className="h-1 w-full cursor-pointer accent-current disabled:cursor-default"
        />
        <div className="mt-0.5 flex justify-between text-xs tabular-nums opacity-80">
          <span>{failed ? 'Could not play' : pending ? 'Sending…' : formatClock(Math.floor(position))}</span>
          <span>{formatClock(Math.round(total))}</span>
        </div>
      </div>
      <audio
        ref={audioRef}
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setPosition(0);
          if (currentlyPlaying === audioRef.current) currentlyPlaying = null;
        }}
        onTimeUpdate={(event) => setPosition(event.currentTarget.currentTime)}
        onError={() => {
          setFailed(true);
          setPlaying(false);
        }}
      />
    </div>
  );
}
