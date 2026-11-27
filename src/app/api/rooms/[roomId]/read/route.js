import { json, parseOptionalJson } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { markReadSchema } from '@/lib/validators/message';
import { markRead } from '@/services/messageService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// "I have read up to here." Allowed in archived rooms too (managers/supervisors can read archives).
export const POST = withAuth(
  async (request, { user, room }) => {
    const { lastMessageId } = await parseOptionalJson(request, markReadSchema);
    return json(await markRead(user, room, lastMessageId));
  },
  { room: { param: 'roomId' } },
);
