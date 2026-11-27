const AVATARS = [
  ['#1c2b46', '#3b5b94'],
  ['#0f766e', '#14b8a6'],
  ['#9a3412', '#f59e0b'],
  ['#6d28d9', '#8b5cf6'],
  ['#be123c', '#fb7185'],
  ['#0369a1', '#38bdf8'],
];

export const initialsOf = (name = '') =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('') || '?';

/** Initials tile with a colour derived from the name. Decorative (aria-hidden). */
export default function Avatar({ name = '', className = '' }) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 997;
  const [a, b] = AVATARS[h % AVATARS.length];
  return (
    <span aria-hidden="true" className={`ft-avatar ${className}`} style={{ '--a': a, '--b': b }}>
      {initialsOf(name)}
    </span>
  );
}
