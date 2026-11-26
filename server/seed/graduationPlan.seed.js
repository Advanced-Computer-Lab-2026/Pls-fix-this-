// Adds one advising student who CAN be given a complete graduation plan (reqs 103-107), to try the
// Graduation plan tab: semester 8, so semesters 9 and 10 are left. Run after
// npm run seed:evaluation (needs the curriculum, the terms and the Test Advisor).
// Only touches this student. When she already exists nothing changes (so the shared seed can run
// again); with --reset her profile and transcript are reset and any graduation plan of hers is
// deleted, so it can be tried again from the start.
//
//   node seed/graduationPlan.seed.js [--reset]
//
// Yara Nabil 52-2000: CSEN, semester 8, good standing, every course of semesters 1-7 and every
// language course passed, no elective yet (the curriculum has no CSEN semester-8 courses).
// Left: semester 9 (DMET 901, CSEN 901, CSEN 903: Winter only, 12 h) and semester 10 (HUMA 1001,
// HUMA 1002, CSEN 1001, CSEN 1002, CSEN 1003: Spring only, 18 h) + 4 electives.
// During Winter 2026/2027 her plan terms are Spring 2026/2027 (semester 9 -> 24 h),
// Summer 2026/2027 (24 h) and Winter 2027/2028 (semester 10 -> 24 h).
// Assigned to Test Advisor (advisor@guc.edu.eg), the only Advisor who can work on her plan.
// One complete plan that passes every check (on time: nothing after semester 10):
//   Spring 2026/2027: HUMA 1001, HUMA 1002, CSEN 1001, CSEN 1002, CSEN 1003, CSEN 906  (22 h)
//   Winter 2027/2028: DMET 901, CSEN 901, CSEN 903, CSEN 905, CSEN 907, CSEN 909       (24 h)
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import Course from '../src/modules/courses/courses.model.js';
import AcademicRecord from '../src/modules/academic-records/academic-records.model.js';
import GraduationPlan from '../src/modules/graduation_plans/graduation_plans.model.js';
import { summarizeOutcomes } from '../src/modules/academic-records/academic-records.rules.js';

const STUDENT = {
  fullName: 'Yara Nabil',
  gucEmail: 'yara.nabil@student.guc.edu.eg',
  password: 'Password1234!',
  studentId: '52-2000',
  role: 'student',
  studentType: 'advising',
  faculty: 'MET',
  major: 'CSEN',
  currentSemester: 8,
  academicStanding: 'good_standing',
  advisingReasons: ['transfer'],
  isActive: true,
};
const ADVISOR_EMAIL = 'advisor@guc.edu.eg';
const GRADES = ['A', 'A-', 'B+', 'B', 'A-', 'B+'];
// Language courses have no recommended semester: taken in semesters 1-4 (as in evaluation.seed.js)
const LANGUAGE_COURSES = { 1: ['AS 102', 'DE 101'], 2: ['SM 101', 'DE 202'], 3: ['DE 303', 'RPW 401'], 4: ['DE 404', 'CPS 402'] };

// Winter 2026/2027 is the running term (the current semester); earlier semesters alternate Spring/Winter back
function termOfSemester(semester, current) {
  const back = current - semester;
  const startYear = 2026 - Math.ceil(back / 2);
  return { academicYear: `${startYear}/${startYear + 1}`, season: back % 2 === 1 ? 'Spring' : 'Winter' };
}

async function seed() {
  await connectDB();
  const courses = await Course.find({ deletedAt: null }).lean();
  if (!courses.length) throw new Error('No courses: run seed/curriculum.seed.js first');
  const byCode = new Map(courses.map((c) => [c.code, c]));

  const entries = [];
  let n = 0;
  for (let semester = 1; semester < STUDENT.currentSemester; semester++) {
    const codes = [
      ...courses
        .filter(
          (c) =>
            c.courseType !== 'elective' &&
            c.recommendedFor.some((r) => r.major === STUDENT.major && r.semester === semester)
        )
        .map((c) => c.code)
        .sort(),
      ...(LANGUAGE_COURSES[semester] ?? []),
    ];
    for (const code of codes) {
      const course = byCode.get(code);
      if (!course) throw new Error(`Course ${code} is missing: run seed/curriculum.seed.js first`);
      entries.push({
        course: course._id,
        courseCode: course.code,
        courseName: course.name,
        creditHours: course.creditHours,
        ...termOfSemester(semester, STUDENT.currentSemester),
        attempt: 'Regular',
        grade: GRADES[n++ % GRADES.length],
      });
    }
  }

  const advisor = await User.findOne({ gucEmail: ADVISOR_EMAIL, role: 'advisor' });
  const { gpa, completedHours } = summarizeOutcomes(entries);
  const fields = { gpa: Math.round(gpa * 100) / 100 };

  let user = await User.findOne({ studentId: STUDENT.studentId });
  if (user && !process.argv.includes('--reset')) {
    console.log(`exists    ${user.studentId} ${user.fullName}: left as she is (run with --reset to start her over)`);
    return;
  }
  let action = 'reset  ';
  if (user) {
    // Only this student's own data; the password is left as it is
    const { password, ...profile } = STUDENT; // eslint-disable-line no-unused-vars
    user.set({ ...profile, ...fields });
    // Only the student's assigned Advisor can work on their graduation plan
    if (advisor && String(user.advisorId) !== String(advisor._id)) {
      user.set({ advisorId: advisor._id, advisorHistory: [{ advisor: advisor._id, to: null }] });
    }
    await user.save();
    await AcademicRecord.deleteOne({ student: user._id });
    const { deletedCount } = await GraduationPlan.deleteMany({ student: user._id });
    if (deletedCount) console.log(`deleted   ${deletedCount} graduation plan(s) of ${user.studentId}`);
  } else {
    action = 'created';
    user = await User.create({
      ...STUDENT,
      ...fields,
      ...(advisor && { advisorId: advisor._id, advisorHistory: [{ advisor: advisor._id, to: null }] }),
    });
  }
  await AcademicRecord.create({ student: user._id, studentId: user.studentId, entries });
  console.log(
    `${action}   ${user.studentId} ${user.fullName} ${user.major} sem ${user.currentSemester} GPA ${gpa.toFixed(2)} ` +
      `${completedHours} h ${entries.length} grades -> ${advisor ? advisor.fullName : 'no advisor'}`
  );
}

try {
  await seed();
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
