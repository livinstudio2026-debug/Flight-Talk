import { json, parseJson } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { toTemplate } from '@/lib/dto';
import { reorderTemplatesSchema } from '@/lib/validators/template';
import { ROLES } from '@/models/constants';
import { reorderTemplates } from '@/services/templateService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Body: { ids: [...] } = every ACTIVE item, in the new order.
export const PATCH = withAuth(
  async (request, { user }) => {
    const { ids } = await parseJson(request, reorderTemplatesSchema);
    const templates = await reorderTemplates(user, ids);
    return json({ templates: templates.map(toTemplate) });
  },
  { roles: [ROLES.MANAGER] },
);
