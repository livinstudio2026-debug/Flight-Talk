'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { refreshSession } from '@/lib/apiClient';
import AuthStage from '@/components/auth-ui/AuthStage';

/** Landing spot when the 15-minute access token expired but the 7-day refresh token is still valid. */
export default function RefreshClient({ next }) {
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;
    refreshSession().then((ok) => {
      if (cancelled) return;
      router.replace(ok ? next : `/login?next=${encodeURIComponent(next)}`);
      if (ok) router.refresh();
    });
    return () => {
      cancelled = true;
    };
  }, [next, router]);

  return (
    <AuthStage hero={false}>
      <div
        role="status"
        aria-live="polite"
        className="ft-pass-in flex w-full max-w-md flex-col items-center gap-7 rounded-3xl border border-white/10 bg-white/[0.04] px-8 py-12 text-center shadow-2xl backdrop-blur"
      >
        <div className="ft-radar" aria-hidden="true">
          <span className="ft-blip" style={{ top: '26%', left: '62%' }} />
          <span className="ft-blip" style={{ top: '64%', left: '30%', animationDelay: '0.7s' }} />
          <span className="ft-blip" style={{ top: '48%', left: '74%', animationDelay: '1.3s' }} />
        </div>
        <div>
          <h1
            className="text-4xl font-semibold tracking-tight text-white"
            style={{ fontFamily: 'var(--font-ft-display)' }}
          >
            Signing in…
          </h1>
          <p className="mt-2 text-base text-slate-300">Renewing your session. You&rsquo;ll be right back where you were.</p>
        </div>
      </div>
    </AuthStage>
  );
}
