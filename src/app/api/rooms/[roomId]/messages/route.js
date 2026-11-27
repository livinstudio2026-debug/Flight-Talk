import { json, parseJson, parseQuery } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { toMessage } from '@/lib/dto';
import { listMessagesQuerySchema, sendMessageSchema } from '@/lib/validators/message';
import { listMessages, sendTextMessage } from '@/services/messageService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// History, oldest first within the page. ?before=<id> = older page, ?after=<id> = catch up.
// Same access rules as the room itself (requireRoomAccess): staff only see their own rooms.
export const GET = withAuth(
  async (request, { room }) => {
    const query = parseQuery(request, listMessagesQuerySchema);
    const { messages, hasMore } = await listMessages(room, query);
    return json({ messages: messages.map(toMessage), hasMore });
  },
  { room: { param: 'roomId' } },
);

// Send a text message. ACTIVE rooms only (archived -> 409 for managers/supervisors, 404 for staff).
// 201 when saved, 200 with created:false when the same clientId was already saved (a retry).
export const POST = withAuth(
  async (request, { user, room }) => {
    const input = await parseJson(request, sendMessageSchema);
    const { message, created } = await sendTextMessage(user, room, input);
    return json({ message: toMessage(message), created }, created ? 201 : 200);
  },
  { room: { param: 'roomId', write: true } },
);
