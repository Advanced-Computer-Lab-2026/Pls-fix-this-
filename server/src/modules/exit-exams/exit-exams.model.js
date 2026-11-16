// Model: one exit-exam request an Advisor submits for an advising student (req 108)
// and the Coordinator's decision on it (req 109). Only stored facts live here.
import mongoose from 'mongoose';
import {
  integer, actorSnapshotSchema, USER_MODEL, COURSE_MODEL, EXIT_EXAM_REQUEST_MODEL,
} from '../../core/utils/schemaHelpers.js';
import { DECISIONS, REASON_CODES } from './exit-exams.rules.js';

const { ObjectId } = mongoose.Schema.Types;

// Append-only log of every status change (req 115 will show it to the student)
const statusChangeSchema = new mongoose.Schema(
  {
    status: { type: String, enum: DECISIONS, required: true },
    at: { type: Date, default: Date.now },
    actor: actorSnapshotSchema,
    note: { type: String, trim: true },
  },
  { _id: false }
);

const exitExamRequestSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: USER_MODEL, required: true },
    requestedBy: { type: ObjectId, ref: USER_MODEL, required: true },

    // The one remaining failed course. Code, name and hours are copied at submission so the
    // request still reads correctly if the catalogue changes later.
    course: { type: ObjectId, ref: COURSE_MODEL, required: true },
    courseCode: { type: String, required: true, trim: true },
    courseName: { type: String, trim: true },
    creditHours: integer({ min: 0 }),
    failedGrade: { type: String, trim: true },

    // Why the course cannot be placed in the next Winter, Spring or Summer term
    reason: { type: String, enum: REASON_CODES, required: true },
    explanation: { type: String, trim: true, required: true },

    // Req 109
    decision: { type: String, enum: DECISIONS, default: 'Pending' },
    decisionNote: { type: String, trim: true },
    decidedBy: actorSnapshotSchema,
    decidedAt: Date,

    statusHistory: { type: [statusChangeSchema], default: [] },
  },
  // createdAt is the submission date
  { timestamps: true }
);

exitExamRequestSchema.index({ createdAt: -1 });
// hasApprovedExitExam (Team 5's graduation-plan submission, req 107)
exitExamRequestSchema.index({ student: 1, decision: 1, course: 1 });
// At most one pending request per student, even if two are submitted at the same moment
exitExamRequestSchema.index({ student: 1 }, { unique: true, partialFilterExpression: { decision: 'Pending' } });

export default mongoose.model(EXIT_EXAM_REQUEST_MODEL, exitExamRequestSchema);
