import { json } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { toChecklistItem } from '@/lib/dto';
import { completeItem } from '@/services/checklistService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Tick an item. Idempotent: if it is already done you get the existing record and changed:false.
// ACTIVE rooms only (archived -> 409 for managers/supervisors, 404 for staff).
export const POST = withAuth(
  async (_request, { user, room, params }) => {
    const { item, changed } = await completeItem(user, room, params.itemId);
    return json({ item: toChecklistItem(item), changed });
  },
  { room: { param: 'roomId', write: true } },
);
