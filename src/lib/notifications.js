export function describeNotification(notification) {
  const p = notification.payload ?? {};
  const flight = p.flightNumber ? `${p.flightNumber}${p.flightDate ? ` (${p.flightDate})` : ''}` : 'a flight';
  switch (notification.type) {
    case 'ROOM_ASSIGNED':
      return `You were added to flight ${flight}${p.assignedBy ? ` by ${p.assignedBy}` : ''}.`;
    case 'ROOM_REMOVED':
      return `You were removed from flight ${flight}${p.removedBy ? ` by ${p.removedBy}` : ''}.`;
    case 'ROOM_ARCHIVED':
      return `Flight ${flight} was archived by ${p.archivedBy ?? 'a manager'}. The room is now closed.`;
    case 'MENTIONED':
      return `${p.mentionedBy ?? 'Someone'} tagged you in flight ${flight}.`;
    default:
      return 'You have a new notification.';
  }
}

export const notificationHref = (notification) =>
  (notification.type === 'ROOM_ASSIGNED' || notification.type === 'MENTIONED') && notification.payload?.roomId
    ? `/rooms/${notification.payload.roomId}`
    : null;

export function mergeNotification(list, incoming, limit = 20) {
  if (list.some((n) => n.id === incoming.id)) return list;
  return [incoming, ...list]
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
    .slice(0, limit);
}
