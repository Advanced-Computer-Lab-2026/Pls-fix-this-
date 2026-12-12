// Model: one chat with the assistant. A chat belongs to one browser tab (the widget keeps its id in
// sessionStorage), so the assistant's memory is that tab's questions only, never another tab's,
// device's or person's signed in as the same student. "New chat" deletes it; a chat no tab uses any
// more is deleted 30 days after its last message.
//
// Collection chatbotchats. The older chatconversations collection held one conversation per student
// (a unique index on student, which would refuse a second chat); it is no longer read, and its
// documents expire through their own TTL index.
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
    // Only on the assistant's messages: what the widget drew under the answer (e.g. the Living plan
    // as the tool returned it). A snapshot of what that answer showed, like its text; the widget
    // reloads live data when the student acts on it.
    cards: { type: [mongoose.Schema.Types.Mixed], default: undefined },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const chatSchema = new mongoose.Schema(
  {
    // A student has as many chats as tabs they asked from; every read is by { _id, student }
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    messages: { type: [messageSchema], default: [] },
    // Moved 30 days ahead on every message (CONVERSATION_DAYS)
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

// MongoDB deletes expired chats about once a minute
chatSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model('ChatbotChat', chatSchema);
