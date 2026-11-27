import { json, parseJson } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { toChecklistItem, toMessage, toPublicRoom } from '@/lib/dto';
import { deleteArchiveSchema } from '@/lib/validators/archive';
import { ROLES } from '@/models/constants';
import { deleteArchive, getArchiveDetail } from '@/services/archiveService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Full history of one archived flight: details, team, checklist record, corrections, chat.
// An ACTIVE room is not an archive (404).
export const GET = withAuth(
  async (_request, { room }) => {
    const d = await getArchiveDetail(room);
    return json({
      room: toPublicRoom(d.room),
      archivedBy: d.archivedBy
        ? { id: String(d.archivedBy._id), name: d.archivedBy.name, employeeId: d.archivedBy.employeeId }
        : null,
      members: d.members,
      checklist: { items: d.items.map(toChecklistItem), summary: d.summary },
      undos: d.undos,
      counts: d.counts,
      messages: d.messages.map(toMessage),
      hasMoreMessages: d.hasMoreMessages,
    });
  },
  { roles: [ROLES.MANAGER, ROLES.SUPERVISOR], room: { param: 'roomId' } },
);

// Delete (soft) an archived room (manager only). Body: { confirmFlightNumber } must equal the
// flight number. Only ARCHIVED rooms can be deleted (active -> 409).
export const DELETE = withAuth(
  async (request, { user, room }) => {
    const { confirmFlightNumber } = await parseJson(request, deleteArchiveSchema);
    const deleted = await deleteArchive(user, room, confirmFlightNumber);
    return json({ deleted: true, flightNumber: deleted.flightNumber, flightDate: deleted.flightDate });
  },
  { roles: [ROLES.MANAGER], room: { param: 'roomId' } },
);
