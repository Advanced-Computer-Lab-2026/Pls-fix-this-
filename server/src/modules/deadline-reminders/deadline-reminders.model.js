// Model: one advising-deadline reminder sent to one staff member (req 121).
// Kept so the job, which runs several times a day, sends each reminder only once.
import mongoose from 'mongoose';
import { USER_MODEL, ACADEMIC_TERM_MODEL } from '../../core/utils/schemaHelpers.js';

const { ObjectId } = mongoose.Schema.Types;

const deadlineReminderSchema = new mongoose.Schema(
  {
    term: { type: ObjectId, ref: ACADEMIC_TERM_MODEL, required: true },
    // Which reminder: days before the deadline (3 or 1)
    daysBefore: { type: Number, required: true },
    recipient: { type: ObjectId, ref: USER_MODEL, required: true },
    recipientRole: { type: String, enum: ['advisor', 'coordinator'], required: true },
    // Open schedules named in the reminder
    openSchedules: { type: Number, required: true },
  },
  // createdAt is when the reminder was sent
  { timestamps: true }
);

// Each person gets each reminder of a term once, even if two job runs overlap
deadlineReminderSchema.index({ term: 1, daysBefore: 1, recipient: 1 }, { unique: true });
deadlineReminderSchema.index({ createdAt: -1 });

export default mongoose.model('DeadlineReminder', deadlineReminderSchema);
