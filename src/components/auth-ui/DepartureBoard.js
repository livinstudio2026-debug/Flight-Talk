'use client';

import { useEffect, useRef, useState } from 'react';

// Ground-handling milestones, the same kind of updates crews post in Flight Talk rooms.
const ROWS = [
  { code: 'FT 204', gate: 'B12', status: 'BOARDING', tone: 'text-emerald-300' },
  { code: 'FT 318', gate: 'A04', status: 'BAGS LOADED', tone: 'text-sky-300' },
  { code: 'FT 077', gate: 'C21', status: 'FUELING', tone: 'text-amber-300' },
  { code: 'FT 452', gate: 'B03', status: 'CATERING', tone: 'text-violet-300' },
  { code: 'FT 129', gate: 'A17', status: 'PUSHBACK', tone: 'text-rose-300' },
];
const STATUS_LEN = Math.max(...ROWS.map((r) => r.status.length));
const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ';

function pad(text, len) {
  return text.padEnd(len, ' ').slice(0, len);
}

function FlapText({ text, size = 'text-lg' }) {
  const [shown, setShown] = useState(text);
  const [flipping, setFlipping] = useState(() => Array(text.length).fill(false));
  const shownRef = useRef(text);

  useEffect(() => {
    const target = text;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timers = [];
    if (reduce) {
      timers.push(
        setTimeout(() => {
          shownRef.current = target;
          setShown(target);
        }, 0),
      );
      return () => timers.forEach(clearTimeout);
    }
    [...target].forEach((finalChar, i) => {
      const spins = 3 + (i % 4);
      for (let s = 0; s <= spins; s += 1) {
        timers.push(
          setTimeout(
            () => {
              const ch = s === spins ? finalChar : CHARS[Math.floor(Math.random() * CHARS.length)];
              const next = [...shownRef.current];
              next[i] = ch;
              shownRef.current = next.join('');
              setShown(shownRef.current);
              setFlipping((prev) => {
                const f = [...prev];
                f[i] = true;
                return f;
              });
            },
            i * 45 + s * 70,
          ),
        );
      }
    });
    return () => timers.forEach(clearTimeout);
  }, [text]);

  return (
    <span className={`inline-flex ${size}`} aria-hidden="true">
      {[...shown].map((ch, i) => (
        <span key={i} className="ft-flap" data-flip={flipping[i] ? '1' : '0'}>
          <span>{ch === ' ' ? '\u00A0' : ch}</span>
        </span>
      ))}
    </span>
  );
}

export default function DepartureBoard() {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setIndex((i) => (i + 1) % ROWS.length), 3600);
    return () => clearInterval(id);
  }, []);

  // Show three rows, rotating the list so the board keeps "updating".
  const visible = [0, 1, 2].map((k) => ROWS[(index + k) % ROWS.length]);
  const live = visible[0];

  return (
    <div
      className="w-full max-w-xl rounded-2xl border border-white/10 bg-black/30 p-4 shadow-2xl backdrop-blur sm:p-5"
      role="img"
      aria-label={`Live ground operations preview. Flight ${live.code} at gate ${live.gate}: ${live.status.toLowerCase()}.`}
    >
      <div className="mb-3 flex items-center justify-between text-xs font-medium tracking-wide text-slate-400">
        <span className="flex items-center gap-2">
          <span className="ft-pulse inline-block h-2 w-2 rounded-full bg-emerald-400 text-emerald-400/60" />
          Live apron
        </span>
        <span>Flight · Gate · Status</span>
      </div>
      <div className="space-y-2.5">
        {visible.map((row, i) => (
          <div
            key={`slot-${i}`}
            className="flex items-center justify-between gap-3 overflow-hidden rounded-xl bg-white/[0.04] px-3 py-2.5 sm:gap-5 sm:px-4"
          >
            <FlapText text={row.code.replace(' ', '')} size="text-base sm:text-xl" />
            <FlapText text={row.gate} size="text-base sm:text-xl" />
            <span className="hidden sm:inline-flex">
              <FlapText text={pad(row.status, STATUS_LEN)} size="text-sm" />
            </span>
            <span className={`text-xs font-semibold sm:hidden ${row.tone}`}>{row.status}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
