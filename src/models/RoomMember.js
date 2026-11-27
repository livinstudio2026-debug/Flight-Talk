import mongoose from 'mongoose';

const { Schema } = mongoose;

const roomMemberSchema = new Schema(
  {
    roomId: { type: Schema.Types.ObjectId, ref: 'FlightRoom', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    assignedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    assignedAt: { type: Date, default: Date.now },
    removedAt: { type: Date, default: null }, // null = currently assigned
  },
  { collection: 'roomMembers', timestamps: false },
);

roomMemberSchema.index({ roomId: 1, userId: 1 }, { unique: true });
roomMemberSchema.index({ userId: 1, removedAt: 1 }); // "my rooms" lookups

export default mongoose.models.RoomMember || mongoose.model('RoomMember', roomMemberSchema);
