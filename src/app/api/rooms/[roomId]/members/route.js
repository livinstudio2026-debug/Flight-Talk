import { json, parseJson } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { toRoomMember } from '@/lib/dto';
import { assignMembersSchema } from '@/lib/validators/member';
import { ROLES } from '@/models/constants';
import { assignMembers, listMembers } from '@/services/allocationService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Managers only. Also works for archived rooms (read-only view of who was assigned).
export const GET = withAuth(
  async (_request, { room }) => {
    const members = await listMembers(room);
    return json({ members: members.map(toRoomMember) });
  },
  { roles: [ROLES.MANAGER], room: { param: 'roomId' } },
);

// Assign one or many users: { userIds: [...] }. ACTIVE rooms only (archived -> 409).
export const POST = withAuth(
  async (request, { user, room }) => {
    const { userIds } = await parseJson(request, assignMembersSchema);
    const result = await assignMembers(user, room, userIds);
    return json(result, result.assigned.length > 0 ? 201 : 200);
  },
  { roles: [ROLES.MANAGER], room: { param: 'roomId', write: true } },
);
