// Seed: one advising student to try the probation warning email (req 118) from the app.
//   Jennie Ayoub (58-1180, jennie.ayoub@student.guc.edu.eg), CSEN semester 3, on probation.
//   Her record has two consecutive semesters (Winter and Spring 2025/2026) with a cumulative GPA of
//   3.70 or above, so the next check (daily, or "Run check now" on Probation warnings) emails her.
// Safe to run again: the account and her record are updated, and her own earlier warnings are removed
// so the email can be sent again. Nobody else is touched.
// Her password is the same as the other seeded accounts: it is copied (already hashed) from the
// seeded test advising student, so no password is written here. Run after seed:all (or teams12).
// Run from server/:  node seed/probation-warning.seed.js
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import Course from '../src/modules/courses/courses.model.js';
import AcademicRecord from '../src/modules/academic-records/academic-records.model.js';
import ProbationWarning from '../src/modules/probation-warnings/probation-warnings.model.js';

const STUDENT = {
  role: 'student',
  fullName: 'Jennie Ayoub',
  gucEmail: 'jennie.ayoub@student.guc.edu.eg',
  studentId: '58-1180',
  studentType: 'advising',
  faculty: 'MET',
  major: 'CSEN',
  currentSemester: 3,
  academicStanding: 'probation',
  advisingReasons: ['probation'],
  isActive: true,
};
// Any seeded account whose password the new one copies (the first that exists)
const PASSWORD_FROM = ['test.advising@student.guc.edu.eg', 'student@student.guc.edu.eg'];
const ADVISOR_EMAIL = 'advisor@guc.edu.eg';

// [season, grade] per course, oldest first. GUC scale: 5.0 is the worst, 3.70 or above is probation.
// Winter: F + D -> 4.50; Spring adds D+ + F -> cumulative 4.43. Two probation semesters in a row.
const GRADES = [
  ['Winter', 'F'],
  ['Winter', 'D'],
  ['Spring', 'D+'],
  ['Spring', 'F'],
];
const YEAR = '2025/2026';

async function seed() {
  await connectDB();

  const source = await User.findOne({ gucEmail: { $in: PASSWORD_FROM } }).select('+password').lean();
  if (!source) throw new Error('No seeded account to copy the password from: run npm run seed:all first');

  const courses = await Course.find({ deletedAt: null, 'recommendedFor.major': STUDENT.major })
    .sort({ code: 1 })
    .limit(GRADES.length)
    .lean();
  if (courses.length < GRADES.length) throw new Error(`Need ${GRADES.length} ${STUDENT.major} courses: run npm run seed:evaluation first`);

  // The account (a new one gets the copied hash; insert/update skip the hashing hook on purpose)
  let student = await User.findOne({ gucEmail: STUDENT.gucEmail });
  if (!student) {
    await User.collection.insertOne({ ...STUDENT, password: source.password, createdAt: new Date(), updatedAt: new Date() });
    student = await User.findOne({ gucEmail: STUDENT.gucEmail });
  } else {
    student.set(STUDENT);
    await student.save();
  }

  // Her advisor, so she shows up in the advisor's advising list
  const advisor = await User.findOne({ gucEmail: ADVISOR_EMAIL, role: 'advisor' });
  if (advisor && String(student.advisorId) !== String(advisor._id)) {
    student.advisorId = advisor._id;
    student.advisorHistory = [{ advisor: advisor._id, assignedAt: new Date(), to: null }];
    await student.save();
  }

  // Her academic record: replaced every run, so it always gives the two probation semesters
  const entries = courses.map((course, i) => ({
    course: course._id,
    courseCode: course.code,
    courseName: course.name,
    creditHours: course.creditHours,
    academicYear: YEAR,
    season: GRADES[i][0],
    attempt: 'Regular',
    grade: GRADES[i][1],
  }));
  await AcademicRecord.findOneAndUpdate(
    { student: student._id },
    { student: student._id, studentId: STUDENT.studentId, entries },
    { upsert: true, runValidators: true }
  );

  // Her earlier warnings, so the next check sends the email again
  const { deletedCount } = await ProbationWarning.deleteMany({ student: student._id });

  console.log(`Jennie Ayoub (${STUDENT.studentId}) is ready: ${entries.map((e) => `${e.season} ${e.courseCode} ${e.grade}`).join(', ')}`);
  console.log(`Advisor: ${advisor ? ADVISOR_EMAIL : 'none (advisor@guc.edu.eg not found)'}; earlier warnings removed: ${deletedCount}`);
}

try {
  await seed();
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
