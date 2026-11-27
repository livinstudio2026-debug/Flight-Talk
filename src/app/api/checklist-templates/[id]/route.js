import { json, parseJson } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { toTemplate } from '@/lib/dto';
import { updateTemplateSchema } from '@/lib/validators/template';
import { ROLES } from '@/models/constants';
import { disableTemplate, updateTemplate } from '@/services/templateService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// label / description / isActive. Affects future rooms only.
export const PATCH = withAuth(
  async (request, { user, params }) => {
    const patch = await parseJson(request, updateTemplateSchema);
    return json({ template: toTemplate(await updateTemplate(user, params.id, patch)) });
  },
  { roles: [ROLES.MANAGER] },
);

// Soft delete: disables the item (its history and existing rooms are untouched).
export const DELETE = withAuth(
  async (_request, { user, params }) => {
    return json({ template: toTemplate(await disableTemplate(user, params.id)) });
  },
  { roles: [ROLES.MANAGER] },
);
