import { json } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { MONITOR_DELAY, ROLES } from '@/models/constants';
import { activeBoard } from '@/services/monitoringService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withAuth(
  async () => {
    const now = new Date();
    const rooms = await activeBoard(now);
    return json({ rooms, delayRule: MONITOR_DELAY, generatedAt: now.toISOString() });
  },
  { roles: [ROLES.MANAGER, ROLES.SUPERVISOR] },
);
