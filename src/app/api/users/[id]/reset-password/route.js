import { json, parseOptionalJson } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { toManagedUser } from '@/lib/dto';
import { resetPasswordSchema } from '@/lib/validators/user';
import { ROLES } from '@/models/constants';
import { resetUserPassword } from '@/services/userService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withAuth(
  async (request, { user, params }) => {
    // Body is optional: an empty body means "generate one for me".
    const input = await parseOptionalJson(request, resetPasswordSchema);
    const { user: updated, temporaryPassword } = await resetUserPassword(user, params.id, input);
    return json({
      user: toManagedUser(updated),
      ...(temporaryPassword ? { temporaryPassword } : {}),
    });
  },
  { roles: [ROLES.MANAGER] },
);
