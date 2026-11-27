import { json, parseJson } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { toManagedUser } from '@/lib/dto';
import { statusSchema } from '@/lib/validators/user';
import { ROLES } from '@/models/constants';
import { setUserStatus } from '@/services/userService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const PATCH = withAuth(
  async (request, { user, params }) => {
    const { isActive } = await parseJson(request, statusSchema);
    return json({ user: toManagedUser(await setUserStatus(user, params.id, isActive)) });
  },
  { roles: [ROLES.MANAGER] },
);
