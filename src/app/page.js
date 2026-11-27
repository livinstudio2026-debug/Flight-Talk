import { redirect } from 'next/navigation';
import { getServerUser } from '@/lib/auth';
import { roleHome } from '@/lib/roles';

export default async function HomePage() {
  const user = await getServerUser();
  if (!user) redirect('/login');
  redirect(user.mustChangePassword ? '/change-password' : roleHome(user.role));
}
