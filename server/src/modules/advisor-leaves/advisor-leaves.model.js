// Model: an advisor's sick leave (Sprint 3) and how their advising students are covered meanwhile.
// The leave's state (awaiting cover, covered, ended) is worked out from these fields, never stored.
import mongoose from 'mongoose';
import { USER_MODEL } from '../../core/utils/schemaHelpers.js';
import { OFFER_STATUSES, END_REASONS, REASON_MAX_LENGTH } from './advisor-leaves.rules.js';

const { ObjectId } = mongoose.Schema.Types;

// One advisor asked to cover a group, and their answer
const offerSchema = new mongoose.Schema(
  {
    advisor: { type: ObjectId, ref: USER_MODEL, required: true },
    status: { type: String, enum: OFFER_STATUSES, default: 'pending' },
    offeredAt: { type: Date, default: Date.now },
    respondedAt: { type: Date, default: null },
  },
  { _id: false }
);

// Where one student stood at a moment that cannot be worked out again later: the day the cover started,
// and the day the leave ended. Comparing the two tells the returning advisor what changed.
const standingSchema = new mongoose.Schema(
  {
    studentId: { type: String, required: true },
    workflowStatus: { type: String, required: true },
    waitingRequests: { type: [String], default: [] },
  },
  { _id: false }
);

// Some of the advisor's students, offered to one or more advisors; the first to accept covers them
const groupSchema = new mongoose.Schema({
  students: [{ type: ObjectId, ref: USER_MODEL }],
  candidates: [{ type: ObjectId, ref: USER_MODEL }],
  offers: { type: [offerSchema], default: [] },
  coverAdvisor: { type: ObjectId, ref: USER_MODEL, default: null },
  coveredAt: { type: Date, default: null },
  before: { type: [standingSchema], default: [] },
  after: { type: [standingSchema], default: [] },
});

const advisorLeaveSchema = new mongoose.Schema(
  {
    advisor: { type: ObjectId, ref: USER_MODEL, required: true },
    filedBy: { type: ObjectId, ref: USER_MODEL, required: true },
    reason: { type: String, trim: true, default: '', maxlength: REASON_MAX_LENGTH },
    startDate: { type: Date, default: Date.now },
    expectedReturn: { type: Date, required: true },
    groups: { type: [groupSchema], default: [] },
    endedAt: { type: Date, default: null },
    endedBy: { type: ObjectId, ref: USER_MODEL, default: null },
    endReason: { type: String, enum: [...END_REASONS, null], default: null },
    // When the advisor closed the "Welcome back" summary of this leave
    returnSeenAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// One open leave per advisor at a time
advisorLeaveSchema.index({ advisor: 1, endedAt: 1 });
advisorLeaveSchema.index({ 'groups.offers.advisor': 1 });

export default mongoose.model('AdvisorLeave', advisorLeaveSchema);
