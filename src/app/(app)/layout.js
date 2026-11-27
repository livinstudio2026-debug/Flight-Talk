import { redirect } from 'next/navigation';
import AppShell from '@/components/AppShell';
import { getServerUser, toPublicUser } from '@/lib/auth';

// Authoritative page-level check; the proxy only verified the token signature.
export default async function AppLayout({ children }) {
  const user = await getServerUser();
  if (!user) redirect('/login');
  if (user.mustChangePassword) redirect('/change-password');

  return <AppShell user={toPublicUser(user)}>{children}</AppShell>;
}
