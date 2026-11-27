import { json } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { ROLES } from '@/models/constants';
import { removeMember } from '@/services/allocationService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Soft removal (sets removedAt). The user loses access on their very next request.
export const DELETE = withAuth(
  async (_request, { user, room, params }) => {
    const removed = await removeMember(user, room, params.userId);
    return json({ removed });
  },
  { roles: [ROLES.MANAGER], room: { param: 'roomId', write: true } },
);
