import mongoose from 'mongoose';

const { Schema } = mongoose;

const roomReadSchema = new Schema(
  {
    roomId: { type: Schema.Types.ObjectId, ref: 'FlightRoom', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    lastReadMessageId: { type: Schema.Types.ObjectId, ref: 'Message', default: null },
  },
  { collection: 'roomReads', timestamps: { createdAt: false, updatedAt: true } },
);

roomReadSchema.index({ roomId: 1, userId: 1 }, { unique: true });

export default mongoose.models.RoomRead || mongoose.model('RoomRead', roomReadSchema);
