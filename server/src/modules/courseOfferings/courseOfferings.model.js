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

    // Always created as draft; Team 4's publish feature (req 27) changes it
    status: { type: String, enum: OFFERING_STATUSES, default: 'draft' },
    publishedAt: { type: Date },
    publishedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },

    // The administrator who created it
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

// A course has at most one offering per term (req 24's "duplicate offerings" relies on this)
courseOfferingSchema.index({ course: 1, term: 1 }, { unique: true });

export default mongoose.model('CourseOffering', courseOfferingSchema);
