import { json, parseQuery } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { toAssignableUser } from '@/lib/dto';
import { assignableQuerySchema } from '@/lib/validators/member';
import { ROLES } from '@/models/constants';
import { listAssignable } from '@/services/allocationService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Candidates for the allocation picker: active staff/supervisors not already in the room.
export const GET = withAuth(
  async (request, { room }) => {
    const query = parseQuery(request, assignableQuerySchema);
    const users = await listAssignable(room, query);
    return json({ users: users.map(toAssignableUser) });
  },
  { roles: [ROLES.MANAGER], room: { param: 'roomId' } },
);
