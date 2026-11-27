/** Small count bubble. Renders nothing for 0. */
export default function UnreadBadge({ count, className = '' }) {
  if (!count || count < 1) return null;
  return (
    <span
      data-testid="unread-badge"
      aria-label={`${count} unread ${count === 1 ? 'message' : 'messages'}`}
      className={`ft-count !h-5 !min-w-5 !bg-[#ffb224] !px-1.5 !text-xs !text-[#101a2c] ${className}`}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}
