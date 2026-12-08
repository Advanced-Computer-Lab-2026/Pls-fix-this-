// Model: one student's conversation with the assistant. Kept so the widget shows the earlier
// messages and the assistant remembers the last few; deleted 30 days after the last message.
import mongoose from 'mongoose';

const messageSchema = new mongoose.Schema(
  {
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, required: true },
    // Only on the assistant's messages: the pages its answer linked to (already checked)
    links: {
      type: [{ label: { type: String, required: true }, to: { type: String, required: true }, _id: false }],
      default: undefined,
    },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const conversationSchema = new mongoose.Schema(
  {
    // One conversation per student; "Start over" deletes it
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    messages: { type: [messageSchema], default: [] },
    // Moved 30 days ahead on every message (CONVERSATION_DAYS)
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

// MongoDB deletes expired conversations about once a minute
conversationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model('ChatConversation', conversationSchema);
