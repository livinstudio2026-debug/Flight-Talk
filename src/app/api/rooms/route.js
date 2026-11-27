import { json, parseJson, parseQuery } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { toRoomListItem, toPublicRoom } from '@/lib/dto';
import { createRoomSchema, listRoomsQuerySchema } from '@/lib/validators/room';
import { ROLES } from '@/models/constants';
import { createRoom, listRooms } from '@/services/roomService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Managers/supervisors see every room; staff only the active rooms they are assigned to.
export const GET = withAuth(async (request, { user }) => {
  const query = parseQuery(request, listRoomsQuerySchema);
  const { items, page, limit, total, totalPages } = await listRooms(user, query);
  return json({ rooms: items.map(toRoomListItem), pagination: { page, limit, total, totalPages } });
});

export const POST = withAuth(
  async (request, { user }) => {
    const input = await parseJson(request, createRoomSchema);
    const { room, checklistItems } = await createRoom(user, input);
    return json({ room: toPublicRoom(room), checklistItems }, 201);
  },
  { roles: [ROLES.MANAGER, ROLES.SUPERVISOR] },
);
