// Model: one academic record per student, holding every graded attempt and the current registrations
import mongoose from 'mongoose';
import { integer, USER_MODEL, COURSE_MODEL } from '../../core/utils/schemaHelpers.js';
import { SEASONS, ATTEMPTS, GRADES, isAcademicYear } from './academic-records.rules.js';

const { ObjectId } = mongoose.Schema.Types;

// e.g. "2024-2025": two consecutive years
const academicYear = {
  type: String,
  required: true,
  validate: { validator: isAcademicYear, message: '{VALUE} must be two consecutive years, e.g. 2024-2025' },
};

// TEMP: Team 3's Course model when it is loaded; until their module is merged, a minimal
// stand-in on the same collection so the catalogue can be seeded and req 54 tested.
// Call it at request time (after every module has loaded), never at import time.
export function getCourseModel() {
  if (mongoose.models[COURSE_MODEL]) return mongoose.models[COURSE_MODEL];
  const standIn = new mongoose.Schema(
    {
      code: { type: String, required: true, trim: true, uppercase: true },
      name: { type: String, required: true, trim: true },
      creditHours: integer({ required: true, min: 0 }),
      season: { type: String, required: true },
      majors: { type: [String], default: [] },
      recommendedSemester: integer({ min: 1 }),
      courseType: { type: String, enum: ['core', 'elective', 'huma'] },
      prerequisites: [{ type: ObjectId, ref: COURSE_MODEL }],
    },
    { strict: false } // keeps Team 3's other fields as-is
  );
  return mongoose.model(COURSE_MODEL, standIn);
}

// Course identity is copied on purpose: the record must keep showing what the
// student actually took even if the catalogue course is later renamed or deleted.
const courseSnapshot = {
  course: { type: ObjectId, ref: COURSE_MODEL, required: true },
  courseCode: { type: String, required: true, trim: true, uppercase: true },
  courseName: { type: String, required: true, trim: true },
  creditHours: integer({ required: true, min: 0 }),
  academicYear,
  season: { type: String, enum: SEASONS, required: true },
};

// One graded attempt of a course
const entrySchema = new mongoose.Schema(
  {
    ...courseSnapshot,
    attempt: { type: String, enum: ATTEMPTS, default: 'Regular' },
    grade: { type: String, enum: GRADES, required: true },
  },
  { _id: false }
);

// A course registered this term, no grade yet
const currentCourseSchema = new mongoose.Schema(courseSnapshot, { _id: false });

const academicRecordSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: USER_MODEL, required: true, unique: true },
    // Copy of the student's university ID (e.g. 64-12345), used by the routes
    studentId: { type: String, required: true, unique: true, trim: true },
    entries: { type: [entrySchema], default: [] },
    currentCourses: { type: [currentCourseSchema], default: [] },
  },
  { timestamps: true }
);

export default mongoose.model('AcademicRecord', academicRecordSchema);
