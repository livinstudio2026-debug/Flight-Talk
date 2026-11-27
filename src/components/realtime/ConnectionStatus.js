'use client';

import { useRealtime } from './RealtimeProvider';

const LOOKS = {
  connected: { dot: 'bg-emerald-400', text: 'Live', title: 'Live updates are on' },
  connecting: { dot: 'bg-amber-400 animate-pulse', text: 'Connecting…', title: 'Connecting to live updates' },
  reconnecting: {
    dot: 'bg-amber-400 animate-pulse',
    text: 'Reconnecting…',
    title: 'Connection lost. Reconnecting; the page refreshes itself when it is back.',
  },
  offline: { dot: 'bg-red-500', text: 'Offline', title: 'Live updates are unavailable. Use Refresh.' },
  disabled: {
    dot: 'bg-slate-300',
    text: 'Live off',
    title: 'Live updates are not configured on this server. Use Refresh.',
  },
};

/** Small status pill for the header. */
export default function ConnectionStatus() {
  const { status } = useRealtime();
  const look = LOOKS[status] ?? LOOKS.connecting;
  return (
    <span
      role="status"
      data-testid="connection-status"
      data-status={status}
      title={look.title}
      className="flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-xs font-semibold text-slate-200"
    >
      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${look.dot} ${status === 'connected' ? 'ft-pulse text-emerald-400/60' : ''}`} />
      <span className="hidden sm:inline">{look.text}</span>
      <span className="sr-only sm:hidden">{look.text}</span>
    </span>
  );
}
