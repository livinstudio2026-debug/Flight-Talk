import { z } from 'zod';
import { assertSameOrigin, getClientIp, json, parseJson, route } from '@/lib/http';
import { setAuthCookies } from '@/lib/cookies';
import { toPublicUser } from '@/lib/auth';
import { login } from '@/services/authService';

const bodySchema = z.object({
  identifier: z.string().trim().min(1, 'Employee ID or email is required').max(254),
  password: z.string().min(1, 'Password is required').max(200),
});

export const POST = route(async (request) => {
  assertSameOrigin(request);
  const input = await parseJson(request, bodySchema);
  const { user, session } = await login(input, { ip: getClientIp(request) });
  return setAuthCookies(json({ user: toPublicUser(user) }), session);
});
