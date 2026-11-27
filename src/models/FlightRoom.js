import mongoose from 'mongoose';
import {
  AIRPORT_CODE_REGEX,
  FLIGHT_DATE_REGEX,
  FLIGHT_NUMBER_REGEX,
  ROOM_STATUS,
  ROOM_STATUS_VALUES,
} from './constants.js';

const { Schema } = mongoose;

const flightRoomSchema = new Schema(
  {
    flightNumber: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      match: [FLIGHT_NUMBER_REGEX, 'flightNumber must be 2-8 uppercase letters/digits (e.g. SA849)'],
    },
    // Local operating date, YYYY-MM-DD.
    flightDate: {
      type: String,
      required: true,
      match: [FLIGHT_DATE_REGEX, 'flightDate must be YYYY-MM-DD'],
    },
    origin: {
      type: String,
      trim: true,
      uppercase: true,
      default: '',
      match: [AIRPORT_CODE_REGEX, 'origin must be an airport code'],
    },
    destination: {
      type: String,
      trim: true,
      uppercase: true,
      default: '',
      match: [AIRPORT_CODE_REGEX, 'destination must be an airport code'],
    },
    scheduledDeparture: { type: Date, required: true }, // stored in UTC
    status: { type: String, enum: ROOM_STATUS_VALUES, default: ROOM_STATUS.ACTIVE },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    archivedAt: { type: Date, default: null },
    archivedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    deletedAt: { type: Date, default: null }, // soft delete (Phase 14)
    deletedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    // Set by the purge cron once the room's voice recordings are gone from Cloudinary.
    mediaPurgedAt: { type: Date, default: null },
  },
  { collection: 'flightRooms', timestamps: true },
);

// An archived room must record who archived it and when.
flightRoomSchema.pre('validate', async function archivedFields() {
  if (this.status === ROOM_STATUS.ARCHIVED) {
    if (!this.archivedAt) this.invalidate('archivedAt', 'archivedAt is required for ARCHIVED rooms');
    if (!this.archivedBy) this.invalidate('archivedBy', 'archivedBy is required for ARCHIVED rooms');
  }
});

// One room = one turnaround. Soft-deleted rooms (deletedAt set) do not hold the key, so a manager
// can re-create a flight after deleting its archive. (Phase 14: was a plain unique index; existing
// databases run `npm run seed` once to swap the old index for this one.)
export const LIVE_ROOM_INDEX_NAME = 'flightNumber_1_flightDate_1_live';
flightRoomSchema.index(
  { flightNumber: 1, flightDate: 1 },
  {
    unique: true,
    name: LIVE_ROOM_INDEX_NAME,
    partialFilterExpression: { deletedAt: { $type: 'null' } },
  },
);
flightRoomSchema.index({ deletedAt: 1, mediaPurgedAt: 1 }); // purge cron
flightRoomSchema.index({ status: 1 });
flightRoomSchema.index({ flightDate: 1, status: 1 }); // dashboard: "flights today"
flightRoomSchema.index({ status: 1, scheduledDeparture: 1 }); // live monitoring / delay flag
flightRoomSchema.index({ status: 1, deletedAt: 1, archivedAt: -1 }); // archive listing

export default mongoose.models.FlightRoom || mongoose.model('FlightRoom', flightRoomSchema);
