// Seed: one advising student to try the probation warning email (req 118) from the app.
//   Jennie Ayoub (58-1180, jennie.ayoub@student.guc.edu.eg), CSEN semester 3, on probation.
//   Her record has two consecutive semesters with a cumulative GPA of 3.70 or above: Winter 2025/2026
//   (the CSEN semester-1 courses) and Spring 2025/2026 (semester 2), every grade D+ or worse. The
//   server's job (10 s after it starts, then daily) emails her once for that streak.
// At the end it prints, read-only, who the next check would email: it must be only her, because
// Resend's free plan allows 100 emails a day (shared with the login codes). Anyone else is printed
// as a warning; their data is not changed here.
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
import { semesterStandings, warningDue } from '../src/modules/probation-warnings/probation-warnings.rules.js';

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

// Her two semesters: the CSEN courses of curriculum semester 1 (Winter) and 2 (Spring), with grades
// cycling through these (GUC scale: 5.0 is the worst; D+ is 3.7, the probation line)
const SEMESTERS = [
  { semester: 1, season: 'Winter' },
  { semester: 2, season: 'Spring' },
];
const GRADES = ['D+', 'D', 'F', 'D', 'D+', 'D'];
const YEAR = '2025/2026';

async function seed() {
  await connectDB();

  const source = await User.findOne({ gucEmail: { $in: PASSWORD_FROM } }).select('+password').lean();
  if (!source) throw new Error('No seeded account to copy the password from: run npm run seed:all first');

  const bySemester = await Promise.all(SEMESTERS.map(({ semester }) =>
    Course.find({ deletedAt: null, courseType: { $ne: 'elective' }, recommendedFor: { $elemMatch: { major: STUDENT.major, semester } } })
      .sort({ code: 1 })
      .lean()));
  if (bySemester.some((list) => !list.length)) throw new Error(`No ${STUDENT.major} semester 1-2 courses: run seed/curriculum.seed.js first`);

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

  // Her academic record: written when it differs, so it always gives the two probation semesters
  let n = 0;
  const entries = SEMESTERS.flatMap(({ season }, i) => bySemester[i].map((course) => ({
    course: course._id,
    courseCode: course.code,
    courseName: course.name,
    creditHours: course.creditHours,
    academicYear: YEAR,
    season,
    attempt: 'Regular',
    grade: GRADES[n++ % GRADES.length],
  })));
  const current = await AcademicRecord.findOne({ student: student._id }).lean();
  const key = (list) => JSON.stringify((list ?? []).map((e) => [e.courseCode, e.season, e.academicYear, e.attempt, e.grade]));
  if (key(current?.entries) !== key(entries)) {
    await AcademicRecord.findOneAndUpdate(
      { student: student._id },
      { student: student._id, studentId: STUDENT.studentId, entries },
      { upsert: true, runValidators: true }
    );
  }

  // Her earlier warnings, so the next check sends the email again
  const { deletedCount } = await ProbationWarning.deleteMany({ student: student._id });

  console.log(`Jennie Ayoub (${STUDENT.studentId}) is ready: ${entries.map((e) => `${e.season} ${e.courseCode} ${e.grade}`).join(', ')}`);
  console.log(`Advisor: ${advisor ? ADVISOR_EMAIL : 'none (advisor@guc.edu.eg not found)'}; earlier warnings removed: ${deletedCount}`);
  await printWhoIsDue();
}

// Read-only: the active advising students the next check would email (semesterStandings + warningDue)
async function printWhoIsDue() {
  const students = await User.find({ role: 'student', studentType: 'advising', isActive: true }).select('studentId fullName').lean();
  const [records, warnings] = await Promise.all([
    AcademicRecord.find({ student: { $in: students.map((s) => s._id) } }).select('student entries').lean(),
    ProbationWarning.find({ student: { $in: students.map((s) => s._id) } }).select('student streakStart').lean(),
  ]);
  const entriesOf = new Map(records.map((r) => [String(r.student), r.entries]));
  const due = students.filter((s) => warningDue(
    semesterStandings(entriesOf.get(String(s._id)) ?? []),
    warnings.filter((w) => String(w.student) === String(s._id)).map((w) => w.streakStart)
  ));
  console.log(`Due for a probation warning: ${due.map((s) => `${s.studentId} ${s.fullName}`).join(', ') || 'nobody'}`);
  const others = due.filter((s) => s.studentId !== STUDENT.studentId);
  if (others.length) {
    console.log(`WARNING: the next check would also email ${others.map((s) => s.studentId).join(', ')} ` +
      '(their records make them due; their data is not changed here)');
  }
}

try {
  await seed();
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
