import { json, parseJson } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { toManagedUser } from '@/lib/dto';
import { updateUserSchema } from '@/lib/validators/user';
import { ROLES } from '@/models/constants';
import { getUser, updateUser } from '@/services/userService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withAuth(
  async (_request, { params }) => json({ user: toManagedUser(await getUser(params.id)) }),
  { roles: [ROLES.MANAGER] },
);

export const PATCH = withAuth(
  async (request, { user, params }) => {
    const patch = await parseJson(request, updateUserSchema);
    return json({ user: toManagedUser(await updateUser(user, params.id, patch)) });
  },
  { roles: [ROLES.MANAGER] },
);
