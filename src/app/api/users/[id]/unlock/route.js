import { json } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { toManagedUser } from '@/lib/dto';
import { ROLES } from '@/models/constants';
import { unlockUser } from '@/services/userService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Manager clears a lockout (account lock + per-IP lockouts) so the employee can sign in again. */
export const POST = withAuth(
  async (_request, { user, params }) => json({ user: toManagedUser(await unlockUser(user, params.id)) }),
  { roles: [ROLES.MANAGER] },
);
