// Model: something the assistant prepared for the student to confirm: a study-room booking or a
// message to their advisor. The assistant's tool checks it and saves it here as 'proposed'; the
// widget shows it as a card; only the student's click on the card's button carries it out, once
// (proposed -> running -> done or failed). The model itself never books or sends anything.
//
// Collection chatbotactions. input is exactly what the owning module's service is given when the
// student confirms; details is what the card shows. Deleted CONVERSATION_DAYS after it was made.
import mongoose from 'mongoose';
import { ACTION_KINDS, ACTION_STATUSES } from './chatbot.rules.js';

const actionSchema = new mongoose.Schema(
  {
    // Every read and change is by { _id, student }: a student never reaches another's action
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    // The chat whose answer showed the card (the outcome line is added there); none for the eval script
    chat: { type: mongoose.Schema.Types.ObjectId, ref: 'ChatbotChat', default: null },
    kind: { type: String, enum: ACTION_KINDS, required: true },
    input: { type: mongoose.Schema.Types.Mixed, required: true },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: { type: String, enum: ACTION_STATUSES, default: 'proposed' },
    // When done: what the owning module answered (e.g. the booking); when failed: why
    result: { type: mongoose.Schema.Types.Mixed, default: null },
    error: { type: String, default: null },
    errorDetails: { type: [String], default: undefined },
    confirmedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

// MongoDB deletes expired actions about once a minute
actionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model('ChatbotAction', actionSchema);
