import { json, parseQuery } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { listArchivesQuerySchema } from '@/lib/validators/archive';
import { ROLES } from '@/models/constants';
import { listArchives } from '@/services/archiveService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Archived flights, newest archive first. ?search=&from=&to= (flight dates) &page=&limit=
export const GET = withAuth(
  async (request) => {
    const query = parseQuery(request, listArchivesQuerySchema);
    const { items, page, limit, total, totalPages } = await listArchives(query);
    return json({ archives: items, pagination: { page, limit, total, totalPages } });
  },
  { roles: [ROLES.MANAGER, ROLES.SUPERVISOR] },
);
