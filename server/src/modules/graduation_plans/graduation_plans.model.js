// Model: one graduation plan per advising student (all the terms until graduation).
// Only stored facts live here. Credit-hour limits, unassigned courses and term totals are
// worked out on every read, so they are never stored.
import mongoose from 'mongoose';
import { integer, USER_MODEL } from '../../core/utils/schemaHelpers.js';
import { PLAN_STATUSES, PLAN_SEASONS } from './graduation_plans.rules.js';

const { ObjectId } = mongoose.Schema.Types;

// A course placed in the plan. Code, name, hours and type are copied so the plan still reads
// the same if the catalogue changes later (the same as academic records and extra hours).
const plannedCourseSchema = new mongoose.Schema(
  {
    courseCode: { type: String, required: true, trim: true },
    courseName: { type: String, required: true, trim: true },
    creditHours: integer({ required: true, min: 0 }),
    courseType: { type: String, required: true },
  },
  { _id: false }
);

// One place in the plan, e.g. { academicYear: '2026/2027', season: 'Summer Round 1' }.
// A label only: the academic term does not have to exist yet.
const planTermSchema = new mongoose.Schema(
  {
    academicYear: { type: String, required: true, match: /^\d{4}\/\d{4}$/ },
    season: { type: String, enum: PLAN_SEASONS, required: true },
    courses: { type: [plannedCourseSchema], default: [] },
  },
  { _id: false }
);

const graduationPlanSchema = new mongoose.Schema(
  {
    // One plan per student (a rejected plan goes back to Draft instead of a new plan being made)
    student: { type: ObjectId, ref: USER_MODEL, required: true, unique: true },
    // Copy of the student's university ID (e.g. 64-12345), used by searches
    studentId: { type: String, required: true, trim: true },
    // The Advisor who created the plan (a record only: the student's assigned Advisor works on it)
    createdBy: { type: ObjectId, ref: USER_MODEL, required: true },
    // Semesters the Advisor added after the normal plan (up to semester 10) because the remaining
    // courses do not fit by then; their terms are worked out from this number
    extraSemesters: integer({ min: 0, default: 0 }),
    status: { type: String, enum: PLAN_STATUSES, default: 'Draft' },
    // When and by whom it was last submitted for the Coordinator's decision (107); null while a draft.
    // The submitting Advisor keeps seeing the plan in their list (110) even after a reassignment.
    submittedAt: { type: Date, default: null },
    submittedBy: { type: ObjectId, ref: USER_MODEL, default: null },
    // The Coordinator's last decision (113): kept while the plan is Accepted or Rejected, so the
    // Advisor can read the note; cleared when the plan is submitted again
    decision: {
      type: new mongoose.Schema(
        {
          decidedBy: { type: ObjectId, ref: USER_MODEL, required: true },
          decidedAt: { type: Date, required: true },
          responseNote: { type: String, required: true, trim: true },
        },
        { _id: false }
      ),
      default: null,
    },
    // The plan's places in date order, fixed when the plan is created
    terms: { type: [planTermSchema], default: [] },
  },
  { timestamps: true }
);

export default mongoose.model('GraduationPlan', graduationPlanSchema);
