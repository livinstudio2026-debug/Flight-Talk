import { requirePageUser } from '@/lib/pageAuth';
import StaffManager from '@/components/staff/StaffManager';
import { ROLES } from '@/models/constants';

export const metadata = { title: 'Staff management · Flight Talk' };

export default async function StaffPage() {
  await requirePageUser({ roles: [ROLES.MANAGER] });
  return <StaffManager />;
}
