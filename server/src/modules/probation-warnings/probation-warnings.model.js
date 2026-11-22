// Model: one probation warning email sent to an advising student (req 118).
// One per probation streak, so the daily job never sends the same warning twice.
import mongoose from 'mongoose';
import { USER_MODEL } from '../../core/utils/schemaHelpers.js';

const { ObjectId } = mongoose.Schema.Types;

const probationWarningSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: USER_MODEL, required: true },
    // Copies at sending time, so the log still reads correctly later
    studentId: { type: String, trim: true },
    sentTo: { type: String, required: true, trim: true },
    // The streak's first probation semester, e.g. "Winter 2025/2026" (names the streak)
    streakStart: { type: String, required: true },
    // The probation semesters the email names, oldest first, and the GPA at the latest one
    semesters: { type: [String], required: true },
    gpa: { type: Number, required: true },
    // Resend's id for the email once it is sent
    emailId: { type: String },
  },
  // createdAt is when the warning was sent
  { timestamps: true }
);

// The same streak is never warned about twice, even if two job runs overlap
probationWarningSchema.index({ student: 1, streakStart: 1 }, { unique: true });
probationWarningSchema.index({ createdAt: -1 });

export default mongoose.model('ProbationWarning', probationWarningSchema);
