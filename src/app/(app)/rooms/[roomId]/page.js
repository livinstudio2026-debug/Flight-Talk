import { notFound } from 'next/navigation';
import { requirePageUser } from '@/lib/pageAuth';
import { requireRoomAccess } from '@/lib/access';
import RoomView from '@/components/rooms/RoomView';

export const metadata = { title: 'Flight room · Flight Talk' };

export default async function RoomPage({ params }) {
  const user = await requirePageUser();
  const { roomId } = await params;
  try {
    await requireRoomAccess(user, roomId); // same gate as the API: staff only see their own rooms
  } catch {
    notFound();
  }
  return <RoomView key={roomId} roomId={roomId} />; // new room = fresh chat state
}
