// Model: one exam clash of one advising student: two (or more) of their midterms, or finals, at the
// same time. Opened when the schedule is published. The student chooses how to sit
// them; a back-to-back choice is approved by the coordinator, who assigns the hall.
// The status (Open, Awaiting approval, Arranged, Resolved) is not stored: it follows from choice and decision.
import mongoose from 'mongoose';
import { USER_MODEL, ACADEMIC_TERM_MODEL, COURSE_MODEL } from '../../core/utils/schemaHelpers.js';
import { CLASH_KINDS } from './exams.rules.js';

const { ObjectId } = mongoose.Schema.Types;
const ROLES = ['student', 'advisor', 'coordinator', 'administrator', 'system'];

const movedSchema = new mongoose.Schema(
  {
    course: { type: ObjectId, ref: COURSE_MODEL, required: true },
    courseCode: { type: String, required: true },
    kind: { type: String, enum: ['alternate_midterm', 'makeup'], required: true },
    date: { type: String, required: true },
    startTime: { type: String, default: null },
    durationMinutes: { type: Number, min: 30, max: 360 },
  },
  { _id: false }
);

const choiceSchema = new mongoose.Schema(
  {
    planId: { type: String, required: true },
    summary: { type: String, required: true },
    moved: { type: [movedSchema], default: [] },
    backToBack: { type: [String], default: undefined }, // course codes sat one after the other
    totalMinutes: Number,
    needsApproval: { type: Boolean, default: false },
    note: { type: String, trim: true, maxlength: 500 },
    by: { type: ObjectId, ref: USER_MODEL, required: true },
    byRole: { type: String, enum: ROLES, required: true },
    at: { type: Date, required: true },
  },
  { _id: false }
);

const decisionSchema = new mongoose.Schema(
  {
    hall: { type: String, required: true, trim: true },
    firstCourseCode: { type: String, required: true }, // which exam is sat first
    note: { type: String, trim: true, maxlength: 500 },
    by: { type: ObjectId, ref: USER_MODEL, required: true },
    at: { type: Date, required: true },
  },
  { _id: false }
);

const historySchema = new mongoose.Schema(
  {
    action: { type: String, enum: ['opened', 'chosen', 'withdrawn', 'approved', 'rejected', 'reminded', 'resolved', 'reopened', 'updated'], required: true },
    by: { type: ObjectId, ref: USER_MODEL },
    byName: String,
    role: { type: String, enum: ROLES, required: true },
    note: String,
    at: { type: Date, required: true },
  },
  { _id: false }
);

const clashCaseSchema = new mongoose.Schema(
  {
    term: { type: ObjectId, ref: ACADEMIC_TERM_MODEL, required: true },
    kind: { type: String, enum: CLASH_KINDS, required: true },
    student: { type: ObjectId, ref: USER_MODEL, required: true },
    exams: [{ type: ObjectId, ref: 'Exam', required: true }],
    examKey: { type: String, required: true }, // the exam ids, sorted: one case per clash
    choice: { type: choiceSchema, default: null },
    decision: { type: decisionSchema, default: null },
    history: { type: [historySchema], default: [] },
    reminderSentAt: Date,
    // set when a change to the published schedule makes the exams no longer clash (status Resolved)
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

clashCaseSchema.index({ term: 1, kind: 1, student: 1, examKey: 1 }, { unique: true });
clashCaseSchema.index({ student: 1 });

export default mongoose.model('ClashCase', clashCaseSchema);
