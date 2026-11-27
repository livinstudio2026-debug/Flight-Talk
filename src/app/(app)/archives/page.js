import { requirePageUser } from '@/lib/pageAuth';
import ArchiveList from '@/components/archives/ArchiveList';
import { ROLES } from '@/models/constants';

export const metadata = { title: 'Archived flights · Flight Talk' };

export default async function ArchivesPage() {
  await requirePageUser({ roles: [ROLES.MANAGER, ROLES.SUPERVISOR] });
  return <ArchiveList />;
}
