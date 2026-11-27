'use client';

import ConfirmActionModal from '@/components/staff/ConfirmActionModal';
import { apiJson } from '@/lib/apiClient';

/**
 * "Archive this room?" dialog (manager only). `room` needs { id, flightNumber } and `pending`
 * (number of operations still not done) so the manager sees what will be frozen.
 */
export default function ArchiveRoomModal({ room, pending = 0, onClose, onArchived }) {
  async function archive() {
    const data = await apiJson(`/api/rooms/${room.id}/archive`, { method: 'POST' });
    onArchived(data);
  }

  return (
    <ConfirmActionModal
      title={`Archive flight ${room.flightNumber}?`}
      confirmLabel="Archive room"
      danger
      onConfirm={archive}
      onClose={onClose}
    >
      <p>
        The room becomes <strong>read-only</strong>: no more messages, voice notes or checklist
        changes. Assigned staff lose access immediately; managers and supervisors can still read it
        under <strong>Archives</strong>.
      </p>
      {pending > 0 && (
        <p
          data-testid="archive-pending-warning"
          className="rounded-md bg-amber-50 px-3 py-2 text-amber-900"
        >
          {pending} {pending === 1 ? 'operation is' : 'operations are'} still not done and will stay
          that way.
        </p>
      )}
      <p className="text-slate-500">This cannot be undone from the app.</p>
    </ConfirmActionModal>
  );
}
