// Model: one academic record per student, holding every graded attempt.
// Current courses are not stored here: they come from the student's processed schedule (Team 4).
import mongoose from 'mongoose';
import { integer, USER_MODEL, COURSE_MODEL } from '../../core/utils/schemaHelpers.js';
import { SEASONS, ATTEMPTS, GRADES, isAcademicYear } from './academic-records.rules.js';

const { ObjectId } = mongoose.Schema.Types;

// e.g. "2024/2025": two consecutive years, the same format as Team 3's terms
const academicYear = {
  type: String,
  required: true,
  validate: { validator: isAcademicYear, message: '{VALUE} must be two consecutive years, e.g. 2024/2025' },
};

// One graded attempt of a course. Course identity is copied on purpose: the record must keep
// showing what the student actually took even if the catalogue course is later renamed or deleted.
const entrySchema = new mongoose.Schema(
  {
    course: { type: ObjectId, ref: COURSE_MODEL, required: true },
    // Team 3's standard form, e.g. "CSEN 102" or "CHEMp 102". Not upper-cased: the variant letter
    // is lowercase in the catalogue, and codes are compared with it as-is.
    courseCode: { type: String, required: true, trim: true },
    courseName: { type: String, required: true, trim: true },
    creditHours: integer({ required: true, min: 0 }),
    academicYear,
    season: { type: String, enum: SEASONS, required: true },
    attempt: { type: String, enum: ATTEMPTS, default: 'Regular' },
    grade: { type: String, enum: GRADES, required: true },
  },
  { _id: false }
);

const academicRecordSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: USER_MODEL, required: true, unique: true },
    // Copy of the student's university ID (e.g. 64-12345), used by the routes
    studentId: { type: String, required: true, unique: true, trim: true },
    entries: { type: [entrySchema], default: [] },
  },
  { timestamps: true }
);

export default mongoose.model('AcademicRecord', academicRecordSchema);
