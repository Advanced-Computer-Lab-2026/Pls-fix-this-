// Creates academic records for the advising students from advising.seed.js; skips any that exist, never deletes
// Run advising.seed.js first so the students exist.
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import AcademicRecord from '../src/modules/academic-records/academic-records.model.js';

// No Course model yet, so each course gets a placeholder id that is shared across students
const courseIds = new Map();
const course = (courseCode, courseName, creditHours) => {
  if (!courseIds.has(courseCode)) courseIds.set(courseCode, new mongoose.Types.ObjectId());
  return { course: courseIds.get(courseCode), courseCode, courseName, creditHours };
};

const MATH = course('MATH101', 'Mathematics I', 6);
const PHYS = course('PHYS101', 'Physics I', 4);
const CSEN = course('CSEN102', 'Introduction to Computer Science', 4);
const DMET = course('DMET501', 'Introduction to Media Engineering', 4);
const NETW = course('NETW501', 'Computer Networks', 4);

const entry = (c, academicYear, season, grade, attempt = 'Regular') => ({ ...c, academicYear, season, grade, attempt });

const RECORDS = {
  '58-1001': {
    entries: [
      entry(MATH, '2023-2024', 'Winter', 'B+'),
      entry(PHYS, '2023-2024', 'Winter', 'F'),
      entry(PHYS, '2023-2024', 'Winter', 'C', 'First Makeup'),
      entry(CSEN, '2023-2024', 'Spring', 'A-'),
      entry(NETW, '2024-2025', 'Winter', 'D'),
    ],
    currentCourses: [{ ...DMET, academicYear: '2025-2026', season: 'Winter' }],
  },
  '58-1002': {
    entries: [
      entry(MATH, '2023-2024', 'Winter', 'C+'),
      entry(DMET, '2023-2024', 'Spring', 'FA'),
      entry(DMET, '2023-2024', 'Spring', 'F', 'First Makeup'),
      entry(DMET, '2023-2024', 'Spring', 'D+', 'Second Makeup'),
    ],
    currentCourses: [{ ...CSEN, academicYear: '2025-2026', season: 'Winter' }],
  },
};

async function seed() {
  await connectDB();

  for (const [studentId, data] of Object.entries(RECORDS)) {
    const student = await User.findOne({ studentId, role: 'student' });
    if (!student) {
      console.log(`skipped  ${studentId}: student not found (run advising.seed.js first)`);
      continue;
    }
    const existing = await AcademicRecord.findOne({ student: student._id });
    const record = existing ?? (await AcademicRecord.create({ student: student._id, studentId, ...data }));
    console.log(`${existing ? 'exists ' : 'created'}  ${studentId}  ${record._id}`);
  }
  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
