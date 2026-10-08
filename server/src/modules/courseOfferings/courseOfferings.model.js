// Model: Mongoose schema and model
// A course offering: one catalogue course given in one academic term ("CSEN 401 in Winter 2026/2027").
// Only fields, types and field rules. Instructors and slots live in their own collections.
import mongoose from 'mongoose';
import { OFFERING_STATUSES } from './courseOfferings.rules.js';
import { MAJORS } from '../courses/courses.rules.js';

// Which major/semester groups may take the offering this term (embedded)
// e.g. [{ major: 'CSEN', semester: 4 }, { major: 'DMET', semester: 4 }]
const eligibleGroupSchema = new mongoose.Schema(
  {
    major: { type: String, enum: MAJORS, required: true },
    semester: { type: Number, min: 1, max: 10, required: true },
  },
  { _id: false }
);

const courseOfferingSchema = new mongoose.Schema(
  {
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
    // The academic year and season come from the term
    term: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true },

    eligibleGroups: { type: [eligibleGroupSchema], default: [] },
    // The eligible groups as keys ("CSEN-4"), set by the service from eligibleGroups (never an input).
    // Only there for the unique index below: one offering per course, per term, per study group.
    groupKeys: { type: [String], default: [] },

    // Always created as draft; Team 4's publish feature (req 27) changes it
    status: { type: String, enum: OFFERING_STATUSES, default: 'draft' },
    publishedAt: { type: Date },
    publishedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },

    // The administrator who created it
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

// A study group gets each course from at most one offering per term; the same course can have
// separate offerings for different study groups (e.g. DMET 502 for DMET sem 5 and for CSEN sem 7).
// Req 24's "duplicate offerings" skips existing (course, term, study group) combinations.
courseOfferingSchema.index({ course: 1, term: 1, groupKeys: 1 }, { unique: true });

export default mongoose.model('CourseOffering', courseOfferingSchema);
