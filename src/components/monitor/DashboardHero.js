'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { fontClasses } from '@/components/auth-ui/fonts';

function useClock() {
  const [now, setNow] = useState(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);
  return now;
}

function greeting(date) {
  const h = date.getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

/** Top band of the dashboard. `user` is already verified on the server. */
export default function DashboardHero({ user }) {
  const now = useClock();
  const firstName = (user.name ?? '').trim().split(/\s+/)[0];

  return (
    <div className={`${fontClasses} ft-band ft-pass-in px-6 pb-16 pt-7 sm:px-9 sm:pb-20 sm:pt-9`}>
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="min-w-0">
          <p className="h-6 text-base font-medium text-amber-300" style={{ fontFamily: 'var(--font-ft-body)' }}>
            {now ? `${greeting(now)}${firstName ? `, ${firstName}` : ''}` : '\u00A0'}
          </p>
          <h1
            className="mt-1 text-5xl font-semibold leading-none tracking-tight sm:text-6xl"
            style={{ fontFamily: 'var(--font-ft-display)' }}
          >
            Operations dashboard
          </h1>
          <p className="mt-3 text-base text-slate-300" style={{ fontFamily: 'var(--font-ft-body)' }}>
            Signed in as <strong className="font-semibold text-white">{user.name}</strong> ({user.employeeId}) · {user.role}
          </p>
        </div>

        <div className="flex flex-col items-start gap-3 sm:items-end">
          <div className="text-left sm:text-right" aria-hidden={now ? undefined : 'true'}>
            <div
              className="text-5xl font-semibold leading-none tabular-nums tracking-wide sm:text-6xl"
              style={{ fontFamily: 'var(--font-ft-display)' }}
            >
              {now ? now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }) : '--:--'}
              <span className="ml-1 align-top text-2xl text-amber-300">
                {now ? String(now.getSeconds()).padStart(2, '0') : '--'}
              </span>
            </div>
            <div className="mt-1 text-sm text-slate-300" style={{ fontFamily: 'var(--font-ft-body)' }}>
              {now ? now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }) : '\u00A0'}
            </div>
          </div>
          <Link
            href="/flights"
            className="ft-btn-amber"
            style={{ fontFamily: 'var(--font-ft-body)' }}
          >
            Manage flight rooms
          </Link>
        </div>
      </div>
    </div>
  );
}
