import { json, parseJson } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { toChecklistItem } from '@/lib/dto';
import { undoChecklistSchema } from '@/lib/validators/checklist';
import { ROLES } from '@/models/constants';
import { undoItem } from '@/services/checklistService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Managers only, reason required, logged. Resets the item to PENDING.
export const POST = withAuth(
  async (request, { user, room, params }) => {
    const { reason } = await parseJson(request, undoChecklistSchema);
    const item = await undoItem(user, room, params.itemId, reason);
    return json({ item: toChecklistItem(item) });
  },
  { roles: [ROLES.MANAGER], room: { param: 'roomId', write: true } },
);
