import { json, parseJson, parseQuery } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { toTemplate } from '@/lib/dto';
import { createTemplateSchema, listTemplatesQuerySchema } from '@/lib/validators/template';
import { ROLES } from '@/models/constants';
import { createTemplate, listTemplates } from '@/services/templateService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// All items in checklist order; ?active=true|false narrows to one group.
export const GET = withAuth(
  async (request) => {
    const query = parseQuery(request, listTemplatesQuerySchema);
    const templates = await listTemplates(query);
    return json({ templates: templates.map(toTemplate) });
  },
  { roles: [ROLES.MANAGER] },
);

export const POST = withAuth(
  async (request, { user }) => {
    const input = await parseJson(request, createTemplateSchema);
    return json({ template: toTemplate(await createTemplate(user, input)) }, 201);
  },
  { roles: [ROLES.MANAGER] },
);
