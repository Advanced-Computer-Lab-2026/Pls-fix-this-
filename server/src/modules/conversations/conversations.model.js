// Models: advisor chat. One conversation per student–advisor pair, and its messages.
// Whether a conversation is active (the advisor is still the student's current advisor) is derived,
// never stored, so a reassignment or a sick-leave cover makes the old one read-only by itself.
import mongoose from 'mongoose';
import { USER_MODEL } from '../../core/utils/schemaHelpers.js';

const { ObjectId } = mongoose.Schema.Types;

const conversationSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: USER_MODEL, required: true },
    advisor: { type: ObjectId, ref: USER_MODEL, required: true },
    // When the last message was sent (sorts the inbox); null until the first message
    lastMessageAt: { type: Date, default: null },
    // Each side's current "new messages" notification, replaced while it is unread (one per conversation)
    notifications: {
      student: { type: ObjectId, default: null },
      advisor: { type: ObjectId, default: null },
    },
  },
  { timestamps: true }
);

// One conversation per pair
conversationSchema.index({ student: 1, advisor: 1 }, { unique: true });
conversationSchema.index({ advisor: 1, lastMessageAt: -1 });

const messageSchema = new mongoose.Schema(
  {
    conversation: { type: ObjectId, ref: 'Conversation', required: true },
    sender: { type: ObjectId, ref: USER_MODEL, required: true },
    // Emptied when the message is deleted
    body: { type: String, default: '' },
    // Seen by the other side (read receipt); also what makes it unread
    readAt: { type: Date, default: null },
    editedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

messageSchema.index({ conversation: 1, createdAt: -1 });
// Unread messages of a conversation for the badge
messageSchema.index({ conversation: 1, readAt: 1, sender: 1 });

export const Conversation = mongoose.model('Conversation', conversationSchema);
export const Message = mongoose.model('Message', messageSchema);
