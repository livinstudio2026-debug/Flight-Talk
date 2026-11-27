import { json, parseOptionalJson } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { markNotificationsReadSchema } from '@/lib/validators/notification';
import { markNotificationsRead } from '@/services/notificationService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withAuth(async (request, { user }) => {
  const { ids } = await parseOptionalJson(request, markNotificationsReadSchema);
  return json(await markNotificationsRead(user, ids));
});
