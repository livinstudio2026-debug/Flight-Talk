import { json, parseQuery } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { summaryQuerySchema } from '@/lib/validators/dashboard';
import { ROLES } from '@/models/constants';
import { dashboardSummary } from '@/services/monitoringService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withAuth(
  async (request) => {
    const { date } = parseQuery(request, summaryQuerySchema);
    const now = new Date();
    const summary = await dashboardSummary(date ?? now.toISOString().slice(0, 10), now);
    return json({ summary, generatedAt: now.toISOString() });
  },
  { roles: [ROLES.MANAGER, ROLES.SUPERVISOR] },
);
