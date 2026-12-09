// Model: the recovery path a student chose for their accepted graduation plan (the Living plan).
// The accepted plan itself is never changed. Only the student's choices are stored here: what is
// off-plan, the options and the projected plan are worked out again on every read.
import mongoose from 'mongoose';
import { USER_MODEL } from '../../core/utils/schemaHelpers.js';
import { PLAN_SEASONS } from '../graduation_plans/graduation_plans.rules.js';

const { ObjectId } = mongoose.Schema.Types;

// Where one affected course will be taken instead, e.g. { courseCode: 'CSEN 601', academicYear: '2026/2027', season: 'Summer Round 1' }
const choiceSchema = new mongoose.Schema(
  {
    courseCode: { type: String, required: true, trim: true },
    academicYear: { type: String, required: true, match: /^\d{4}\/\d{4}$/ },
    season: { type: String, enum: PLAN_SEASONS, required: true },
  },
  { _id: false }
);

const planRecoverySchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: USER_MODEL, required: true, unique: true },
    // The accepted plan the choices were made for; choices for an older plan are ignored
    graduationPlan: { type: ObjectId, ref: 'GraduationPlan', required: true },
    choices: { type: [choiceSchema], default: [] },
    // When the student last continued with a path (null: never; the drift check also keeps a
    // record here, so updatedAt alone does not mean the student chose anything)
    savedAt: { type: Date, default: null },
    // The student's Advisor saw the saved path (cleared when the student changes it)
    acknowledgedAt: { type: Date, default: null },
    acknowledgedBy: { type: ObjectId, ref: USER_MODEL, default: null },
    // What the student and their Advisor were already told is off-plan for this plan, as
    // "courseCode:reason" keys (the drift check only notifies about keys not in this list)
    notifiedIssues: { type: [String], default: [] },
  },
  { timestamps: true }
);

export default mongoose.model('PlanRecovery', planRecoverySchema);
