import { requirePageUser } from '@/lib/pageAuth';
import AllocationManager from '@/components/allocation/AllocationManager';
import { ROLES } from '@/models/constants';

export const metadata = { title: 'Staff allocation · Flight Talk' };

export default async function AllocationPage({ searchParams }) {
  await requirePageUser({ roles: [ROLES.MANAGER] });
  const { room } = await searchParams;
  const initialRoomId = typeof room === 'string' && /^[a-f0-9]{24}$/i.test(room) ? room : '';
  return <AllocationManager initialRoomId={initialRoomId} />;
}
