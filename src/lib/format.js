/** Small display helpers shared by the browser components. */

export const timeOf = (iso) =>
  new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export const fullTimeOf = (iso) =>
  new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'medium' });

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** Stable key for "which calendar day (local time) is this?", used for the day dividers. */
export const dayKey = (iso) => startOfDay(new Date(iso));

export function dayLabel(iso) {
  const day = startOfDay(new Date(iso));
  const today = startOfDay(new Date());
  if (day === today) return 'Today';
  if (day === today - 24 * 60 * 60 * 1000) return 'Yesterday';
  return new Date(iso).toLocaleDateString([], { dateStyle: 'medium' });
}

export function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}
