import { z } from 'zod';
import { ApiError, json } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { getPusher } from '@/lib/pusher/server';
import { assertChannelAccess } from '@/lib/pusher/authorize';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  socket_id: z.string().regex(/^\d+\.\d+$/, 'Invalid socket id'),
  channel_name: z.string().min(1).max(200),
});

/** pusher-js sends form-encoded data; our own client and the tests send JSON. */
async function readBody(request) {
  const type = request.headers.get('content-type') ?? '';
  if (type.includes('application/json')) return request.json().catch(() => null);
  const form = await request.formData().catch(() => null);
  return form ? Object.fromEntries(form.entries()) : null;
}

// Authorizes ONE private-channel subscription. Same rules as the REST API (requireRoomAccess),
// because hiding the UI is never enough: anyone can open a WebSocket by hand.
export const POST = withAuth(async (request, { user }) => {
  const parsed = bodySchema.safeParse(await readBody(request));
  if (!parsed.success) throw new ApiError(400, 'socket_id and channel_name are required');
  const { socket_id: socketId, channel_name: channelName } = parsed.data;

  const pusher = getPusher();
  if (!pusher) throw new ApiError(503, 'Real-time is not configured on this server');

  await assertChannelAccess(user, channelName); // throws 403 when not allowed
  return json(pusher.authorizeChannel(socketId, channelName));
});
