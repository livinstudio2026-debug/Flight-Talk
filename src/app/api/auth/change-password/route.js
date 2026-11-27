import { z } from 'zod';
import { json, parseJson } from '@/lib/http';
import { setAuthCookies } from '@/lib/cookies';
import { toPublicUser } from '@/lib/auth';
import { passwordSchema } from '@/lib/password';
import { withAuth } from '@/lib/withAuth';
import { changePassword } from '@/services/authService';

const bodySchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required').max(200),
  newPassword: passwordSchema,
});

export const POST = withAuth(
  async (request, { user }) => {
    const input = await parseJson(request, bodySchema);
    const { user: updated, session } = await changePassword(user, input);
    return setAuthCookies(json({ user: toPublicUser(updated) }), session);
  },
  { allowPasswordChange: true },
);
