import { json, parseJson } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { toPublicRoom } from '@/lib/dto';
import { updateRoomSchema } from '@/lib/validators/room';
import { ROLES } from '@/models/constants';
import { getRoomDetail, updateRoom } from '@/services/roomService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Room + members + checklist summary. Access rules live in requireRoomAccess.
export const GET = withAuth(
  async (_request, { room, membership }) => {
    const { members, checklist } = await getRoomDetail(room);
    return json({
      room: toPublicRoom(room),
      membership: membership ? { assignedAt: membership.assignedAt } : null,
      members,
      checklist,
    });
  },
  { room: { param: 'roomId' } },
);

// Edit details: managers and supervisors, ACTIVE rooms only (archived -> 409).
// Archive: POST /api/rooms/[roomId]/archive. Archive list, history and delete: /api/archives.
export const PATCH = withAuth(
  async (request, { user, room }) => {
    const patch = await parseJson(request, updateRoomSchema);
    return json({ room: toPublicRoom(await updateRoom(user, room, patch)) });
  },
  { roles: [ROLES.MANAGER, ROLES.SUPERVISOR], room: { param: 'roomId', write: true } },
);
