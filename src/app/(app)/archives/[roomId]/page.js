import { notFound, redirect } from 'next/navigation';
import { requirePageUser } from '@/lib/pageAuth';
import { requireRoomAccess } from '@/lib/access';
import ArchiveViewer from '@/components/archives/ArchiveViewer';
import { ROLES, ROOM_STATUS } from '@/models/constants';

export const metadata = { title: 'Archived flight · Flight Talk' };

export default async function ArchivePage({ params }) {
  const user = await requirePageUser({ roles: [ROLES.MANAGER, ROLES.SUPERVISOR] });
  const { roomId } = await params;
  let room;
  try {
    ({ room } = await requireRoomAccess(user, roomId)); // 404 for unknown or deleted rooms
  } catch {
    notFound();
  }
  // Still live: it is not an archive yet, send them to the live room.
  if (room.status !== ROOM_STATUS.ARCHIVED) redirect(`/rooms/${roomId}`);
  return <ArchiveViewer key={roomId} roomId={roomId} />;
}
