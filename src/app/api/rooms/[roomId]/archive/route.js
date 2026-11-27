import { json } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { toPublicRoom } from '@/lib/dto';
import { ROLES } from '@/models/constants';
import { archiveRoom } from '@/services/archiveService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Archive a room (manager only). The room becomes read-only; assigned staff lose access at once.
// Already archived -> 409. Unknown room -> 404.
export const POST = withAuth(
  async (_request, { user, room }) => {
    const { room: archived, checklist } = await archiveRoom(user, room);
    return json({ room: toPublicRoom(archived), checklist });
  },
  { roles: [ROLES.MANAGER], room: { param: 'roomId' } },
);
