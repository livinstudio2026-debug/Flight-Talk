import mongoose from 'mongoose';
import {
  MESSAGE_MAX_LENGTH,
  MESSAGE_TYPE,
  MESSAGE_TYPE_VALUES,
  VOICE_MAX_SECONDS,
} from './constants.js';

const { Schema } = mongoose;

const messageSchema = new Schema(
  {
    roomId: { type: Schema.Types.ObjectId, ref: 'FlightRoom', required: true },
    senderId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: MESSAGE_TYPE_VALUES, required: true },
    body: {
      type: String,
      trim: true,
      maxlength: MESSAGE_MAX_LENGTH,
      default: '',
      required: [
        function bodyRequired() {
          return this.type === MESSAGE_TYPE.TEXT;
        },
        'body is required for TEXT messages',
      ],
    },
    // Cloudinary public ID only. Never a public URL.
    audioPublicId: {
      type: String,
      default: null,
      required: [
        function audioRequired() {
          return this.type === MESSAGE_TYPE.VOICE;
        },
        'audioPublicId is required for VOICE messages',
      ],
    },
    audioDuration: { type: Number, min: 0, max: VOICE_MAX_SECONDS + 5, default: null },
    // Cloudinary public ID only (authenticated delivery). Never a public URL.
    imagePublicId: {
      type: String,
      default: null,
      required: [
        function imageRequired() {
          return this.type === MESSAGE_TYPE.IMAGE;
        },
        'imagePublicId is required for IMAGE messages',
      ],
    },
    imageWidth: { type: Number, min: 1, default: null },
    imageHeight: { type: Number, min: 1, default: null },
    // Reply: a short copy (snapshot) of the message being answered, shown as a quote above this one.
    replyTo: {
      type: new Schema(
        {
          messageId: { type: Schema.Types.ObjectId, ref: 'Message', required: true },
          senderName: { type: String, required: true },
          type: { type: String, enum: MESSAGE_TYPE_VALUES, required: true },
          preview: { type: String, default: '' },
        },
        { _id: false },
      ),
      default: undefined,
    },
    // People tagged with @name (TEXT messages). Only members of the room can be tagged; the name is
    // kept as written in the text so the highlight still matches if the account is renamed later.
    mentions: {
      type: [new Schema({ userId: { type: Schema.Types.ObjectId, ref: 'User', required: true }, name: { type: String, required: true } }, { _id: false })],
      default: [],
    },
    // Chosen by the sender's browser (Phase 11). A retry after a timeout reuses it, so the same
    // message can never be saved twice. Messages without one (e.g. seed data) are unaffected.
    clientId: { type: String, default: undefined, maxlength: 64 },
  },
  { collection: 'messages', timestamps: { createdAt: true, updatedAt: false } },
);

messageSchema.index({ roomId: 1, _id: 1 });
messageSchema.index(
  { roomId: 1, senderId: 1, clientId: 1 },
  { unique: true, partialFilterExpression: { clientId: { $type: 'string' } } },
);

export default mongoose.models.Message || mongoose.model('Message', messageSchema);
