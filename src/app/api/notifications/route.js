import { json, parseQuery } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { toNotification } from '@/lib/dto';
import { listNotificationsQuerySchema } from '@/lib/validators/notification';
import { listNotifications } from '@/services/notificationService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withAuth(async (request, { user }) => {
  const { limit, unread: unreadOnly } = parseQuery(request, listNotificationsQuerySchema);
  const { items, unread } = await listNotifications(user, { limit, unreadOnly });
  return json({ notifications: items.map(toNotification), unread });
});
