// Model: one extra-hours request an Advisor submits for an advising student (req 83).
// Only stored facts live here. Prices, subtotals, total cost and the eligibility checks are
// worked out on every read by extra-hours.rules.js, so they are never stored.
import mongoose from 'mongoose';
import {
  integer,
  actorSnapshotSchema,
  USER_MODEL,
  COURSE_MODEL,
  ACADEMIC_TERM_MODEL,
  EXTRA_HOURS_REQUEST_MODEL,
} from '../../core/utils/schemaHelpers.js';
import { DECISIONS, SETTLEMENT_OPTIONS, SETTLEMENT_STATUSES } from './extra-hours.rules.js';

const { ObjectId } = mongoose.Schema.Types;

// A requested course. Code, name and hours are copied at submission so the request
// still reads correctly if the catalogue changes later.
const requestedCourseSchema = new mongoose.Schema(
  {
    course: { type: ObjectId, ref: COURSE_MODEL, required: true },
    courseCode: { type: String, required: true, trim: true },
    courseName: { type: String, trim: true },
    creditHours: integer({ required: true, min: 1 }),
    // A repeated (previously failed) course costs more per hour than a new one
    isRepeated: { type: Boolean, required: true },
  },
  { _id: false }
);

// The student's situation at submission, the inputs the eligibility checks are calculated from
const eligibilitySnapshotSchema = new mongoose.Schema(
  {
    academicStanding: { type: String, enum: ['good_standing', 'probation'], required: true },
    standardAllowance: integer({ required: true, min: 0 }),
    graduatingWithinYear: { type: Boolean, required: true },
    // Team 5, req 60: the request is for the student's bachelor semester (no 3-hour cap)
    bachelorSemester: { type: Boolean, default: false },
  },
  { _id: false }
);

// Append-only log of every status change. Team 1 appends the settlement statuses (req 95).
const statusChangeSchema = new mongoose.Schema(
  {
    status: { type: String, enum: [...DECISIONS, ...SETTLEMENT_STATUSES], required: true },
    at: { type: Date, default: Date.now },
    actor: actorSnapshotSchema,
    note: { type: String, trim: true },
  },
  { _id: false }
);

const extraHoursRequestSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: USER_MODEL, required: true },
    requestedBy: { type: ObjectId, ref: USER_MODEL, required: true },
    // The academic term the extra hours are for (read by schedule validation, req 79)
    term: { type: ObjectId, ref: ACADEMIC_TERM_MODEL, required: true },
    courses: {
      type: [requestedCourseSchema],
      validate: { validator: (list) => list.length > 0, message: 'At least one course is required' },
    },
    eligibilitySnapshot: { type: eligibilitySnapshotSchema, required: true },

    // Owned by Team 2 (reqs 87, 96)
    decision: { type: String, enum: DECISIONS, default: 'Pending' },
    decisionNote: { type: String, trim: true },
    decidedBy: actorSnapshotSchema,
    decidedAt: Date,

    // Set by Team 1's settlement flow (reqs 90-92, 102)
    settlementOption: { type: String, enum: [...SETTLEMENT_OPTIONS, null], default: null },
    settlementStatus: { type: String, enum: [...SETTLEMENT_STATUSES, null], default: null },

    statusHistory: { type: [statusChangeSchema], default: [] },
  },
  // createdAt is the submission date shown to the Coordinator
  { timestamps: true }
);

extraHoursRequestSchema.index({ createdAt: -1 });
extraHoursRequestSchema.index({ student: 1, updatedAt: -1 });
extraHoursRequestSchema.index({ requestedBy: 1, decision: 1 });
// getApprovedExtraHours / getActiveExtraHours: one student's requests in one term
extraHoursRequestSchema.index({ student: 1, term: 1, decision: 1 });

export default mongoose.model(EXTRA_HOURS_REQUEST_MODEL, extraHoursRequestSchema);
