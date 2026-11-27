'use client';

import { useEffect, useRef, useState } from 'react';

/** Eases a number toward `value`. Returns null while `value` is not a number yet. */
export function useCountUp(value, { duration = 700, initial } = {}) {
  const start = typeof value === 'number' ? (initial ?? value) : (initial ?? 0);
  const [display, setDisplay] = useState(start);
  const fromRef = useRef(start);

  useEffect(() => {
    if (typeof value !== 'number') return undefined;
    const from = fromRef.current;
    if (from === value) return undefined;

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const t = setTimeout(() => {
        fromRef.current = value;
        setDisplay(value);
      }, 0);
      return () => clearTimeout(t);
    }

    let raf;
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      const v = Math.round(from + (value - from) * eased);
      fromRef.current = v;
      setDisplay(v);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);

  return typeof value === 'number' ? display : null;
}
