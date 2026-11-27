import { json, parseQuery } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { toMessage } from '@/lib/dto';
import { archiveMessagesQuerySchema } from '@/lib/validators/archive';
import { ROLES } from '@/models/constants';
import { listArchiveMessages } from '@/services/archiveService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Older chat pages of an archived room (oldest first within the page). ?before=<id>&limit=
export const GET = withAuth(
  async (request, { room }) => {
    const query = parseQuery(request, archiveMessagesQuerySchema);
    const { messages, hasMore } = await listArchiveMessages(room, query);
    return json({ messages: messages.map(toMessage), hasMore });
  },
  { roles: [ROLES.MANAGER, ROLES.SUPERVISOR], room: { param: 'roomId' } },
);
