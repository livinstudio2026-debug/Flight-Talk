import { json, parseJson, parseQuery } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { toManagedUser } from '@/lib/dto';
import { createUserSchema, listUsersQuerySchema } from '@/lib/validators/user';
import { ROLES } from '@/models/constants';
import { createUser, listUsers } from '@/services/userService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withAuth(
  async (request) => {
    const query = parseQuery(request, listUsersQuerySchema);
    const { users, page, limit, total, totalPages } = await listUsers(query);
    return json({
      users: users.map(toManagedUser),
      pagination: { page, limit, total, totalPages },
    });
  },
  { roles: [ROLES.MANAGER] },
);

export const POST = withAuth(
  async (request, { user }) => {
    const input = await parseJson(request, createUserSchema);
    const { user: created, temporaryPassword } = await createUser(user, input);
    return json(
      { user: toManagedUser(created), ...(temporaryPassword ? { temporaryPassword } : {}) },
      201,
    );
  },
  { roles: [ROLES.MANAGER] },
);
