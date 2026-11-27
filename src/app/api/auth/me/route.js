import { json } from '@/lib/http';
import { toPublicUser } from '@/lib/auth';
import { withAuth } from '@/lib/withAuth';

export const GET = withAuth(async (_request, { user }) => json({ user: toPublicUser(user) }), {
  allowPasswordChange: true,
});
