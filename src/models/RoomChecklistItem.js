import mongoose from 'mongoose';
import { CHECKLIST_STATUS, CHECKLIST_STATUS_VALUES } from './constants.js';

const { Schema } = mongoose;

// Snapshot copied from the template when a room is created.
const roomChecklistItemSchema = new Schema(
  {
    roomId: { type: Schema.Types.ObjectId, ref: 'FlightRoom', required: true },
    label: { type: String, required: true, trim: true, maxlength: 120 },
    sortOrder: { type: Number, required: true, default: 0 },
    status: { type: String, enum: CHECKLIST_STATUS_VALUES, default: CHECKLIST_STATUS.PENDING },
    completedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    completedAt: { type: Date, default: null },
  },
  { collection: 'roomChecklistItems', timestamps: true },
);

// DONE needs who + when; PENDING must carry neither (keeps undo honest).
roomChecklistItemSchema.pre('validate', async function completionFields() {
  if (this.status === CHECKLIST_STATUS.DONE) {
    if (!this.completedBy) this.invalidate('completedBy', 'completedBy is required when DONE');
    if (!this.completedAt) this.invalidate('completedAt', 'completedAt is required when DONE');
  } else if (this.completedBy || this.completedAt) {
    this.invalidate('status', 'PENDING items cannot have completedBy/completedAt');
  }
});

roomChecklistItemSchema.index({ roomId: 1 });

export default mongoose.models.RoomChecklistItem ||
  mongoose.model('RoomChecklistItem', roomChecklistItemSchema);
