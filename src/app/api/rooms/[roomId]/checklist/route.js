import { json } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { toChecklistItem } from '@/lib/dto';
import { listChecklist } from '@/services/checklistService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Anyone with access to the room (assigned staff, managers, supervisors). Archived rooms: managers/supervisors only.
export const GET = withAuth(
  async (_request, { room }) => {
    const { items, summary } = await listChecklist(room);
    return json({ items: items.map(toChecklistItem), summary });
  },
  { room: { param: 'roomId' } },
);
