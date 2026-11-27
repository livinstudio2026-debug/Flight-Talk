import { redirect } from 'next/navigation';
import { getServerUser } from './auth.js';
import { roleHome } from './roles.js';

/**
 * For Server Component pages: returns the signed-in user, or redirects.
 * Users whose role is not in `roles` are sent to their own home page.
 */
export async function requirePageUser({ roles } = {}) {
  const user = await getServerUser();
  if (!user) redirect('/login');
  if (user.mustChangePassword) redirect('/change-password');
  if (roles && !roles.includes(user.role)) redirect(roleHome(user.role));
  return user;
}
