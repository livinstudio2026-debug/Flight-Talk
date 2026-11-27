import FlightRoom from '../models/FlightRoom.js';
import Message from '../models/Message.js';
import { AUDIT_ACTIONS, MEDIA_PURGE_AFTER_DAYS, MESSAGE_TYPE } from '../models/constants.js';
import { connectDB } from '../lib/db.js';
import { deleteImageAsset, deleteVoiceAsset, isCloudinaryConfigured } from '../lib/cloudinary.js';
import { recordAudit } from './auditService.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Removes the Cloudinary voice recordings and photos of rooms that were soft-deleted more than
 * MEDIA_PURGE_AFTER_DAYS days ago (called by the daily cron, GET /api/cron/purge-media).
 *
 * Safe to run any number of times, and in small bites so one run fits a serverless time limit:
 *  - a room is marked `mediaPurgedAt` only when ALL its recordings were removed (a failed or
 *    unfinished room is simply picked up again next run; deleting an already-gone asset is fine);
 *  - at most `maxRooms` rooms and `maxAssets` recordings per run; `remaining` tells if more is due.
 * Chat rows and audit logs are kept; only the audio files are deleted.
 */
export async function purgeDeletedMedia({ now = new Date(), maxRooms = 25, maxAssets = 200 } = {}) {
  await connectDB();
  const cutoff = new Date(now.getTime() - MEDIA_PURGE_AFTER_DAYS * DAY_MS);
  const due = { deletedAt: { $lte: cutoff }, mediaPurgedAt: null };

  const rooms = await FlightRoom.find(due).sort({ deletedAt: 1, _id: 1 }).limit(maxRooms);
  const result = {
    cutoff,
    configured: isCloudinaryConfigured(),
    roomsChecked: rooms.length,
    roomsPurged: 0,
    assetsDeleted: 0,
    assetsFailed: 0,
    remaining: 0,
  };

  let budget = maxAssets;
  for (const room of rooms) {
    if (budget <= 0) break;

    // Voice recordings AND photos: both live in Cloudinary and both go when the room's media is purged.
    const voices = await Message.find({
      roomId: room._id,
      $or: [
        { type: MESSAGE_TYPE.VOICE, audioPublicId: { $ne: null } },
        { type: MESSAGE_TYPE.IMAGE, imagePublicId: { $ne: null } },
      ],
    })
      .select('type audioPublicId imagePublicId')
      .limit(budget + 1);
    const truncated = voices.length > budget;
    const batch = truncated ? voices.slice(0, budget) : voices;

    let deleted = 0;
    let failed = 0;
    for (const message of batch) {
      const ok =
        message.type === MESSAGE_TYPE.IMAGE
          ? await deleteImageAsset(message.imagePublicId)
          : await deleteVoiceAsset(message.audioPublicId);
      if (ok) deleted += 1;
      else failed += 1;
    }
    budget -= batch.length;
    result.assetsDeleted += deleted;
    result.assetsFailed += failed;

    if (failed === 0 && !truncated) {
      await FlightRoom.updateOne({ _id: room._id }, { $set: { mediaPurgedAt: new Date() } });
      result.roomsPurged += 1;
      await recordAudit({
        actorId: null, // the system
        action: AUDIT_ACTIONS.MEDIA_PURGED,
        entity: 'FlightRoom',
        entityId: room._id,
        metadata: { flightNumber: room.flightNumber, flightDate: room.flightDate, assetsDeleted: deleted },
      });
    }
  }

  result.remaining = await FlightRoom.countDocuments(due);
  return result;
}
