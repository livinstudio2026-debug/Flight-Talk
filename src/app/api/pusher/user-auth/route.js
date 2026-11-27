import { z } from 'zod';
import { ApiError, json } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { getPusher } from '@/lib/pusher/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({ socket_id: z.string().regex(/^\d+\.\d+$/, 'Invalid socket id') });

async function readBody(request) {
  const type = request.headers.get('content-type') ?? '';
  if (type.includes('application/json')) return request.json().catch(() => null);
  const form = await request.formData().catch(() => null);
  return form ? Object.fromEntries(form.entries()) : null;
}

// Signs a connection in as a user. That is what lets the server terminate THIS user's connections
// later (member removed, account deactivated). Only the id is shared, never anything else.
export const POST = withAuth(async (request, { user }) => {
  const parsed = bodySchema.safeParse(await readBody(request));
  if (!parsed.success) throw new ApiError(400, 'socket_id is required');

  const pusher = getPusher();
  if (!pusher) throw new ApiError(503, 'Real-time is not configured on this server');

  return json(pusher.authenticateUser(parsed.data.socket_id, { id: String(user._id) }));
});
