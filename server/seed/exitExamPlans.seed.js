// Adds two advising students with an APPROVED exit-exam request, to try req 107's exception:
// a graduation plan may be submitted when the only unassigned course is a failed one with an
// approved exit exam. Once submitted the plan is read-only until the Coordinator decides (113).
// Run after npm run seed:evaluation (needs the curriculum, the terms, the Test Advisor and a
// Coordinator):  node seed/exitExamPlans.seed.js
//
// Both: CSEN, semester 9 during Winter 2026/2027, good standing, assigned to Test Advisor
// (advisor@guc.edu.eg). Every course of semesters 1-8 passed (the bachelor project included),
// every semester-9 course taken early (Winter only), 4 electives passed, EXCEPT one Winter-only
// semester-7 course that was failed. Its next Winter is after semester 10, so it cannot be
// placed in time: the Advisor asked for an exit exam and the Coordinator approved it.
// What is left: semester 10 (Spring 2026/2027): HUMA 1001, HUMA 1002, CSEN 1001, CSEN 1002, CSEN 1003,
// plus any core course added to the catalogue in the app.
//
//   Omar Khaled  52-2101  failed CSEN 701 (F)   no plan yet: build it in the Graduation plan tab
//                         (place every other remaining course, leave CSEN 701 out)
//                         and Submit: it goes through and becomes read-only
//   Mariam Fouad 52-2102  failed CSEN 703 (FF)  no plan yet: the same, leaving CSEN 703 out
// (Set submitPlan: true on a student to have the seed create and submit the plan instead.)
//
// Only touches these two students. One who already exists is left as they are (so the shared seed
// can run again); with --reset their transcript, graduation plans and exit-exam requests are reset.
//   node seed/exitExamPlans.seed.js [--reset]
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import Course from '../src/modules/courses/courses.model.js';
import AcademicRecord from '../src/modules/academic-records/academic-records.model.js';
import GraduationPlan from '../src/modules/graduation_plans/graduation_plans.model.js';
import ExitExamRequest from '../src/modules/exit-exams/exit-exams.model.js';
import { summarizeOutcomes } from '../src/modules/academic-records/academic-records.rules.js';
import { createRequest, decideRequest } from '../src/modules/exit-exams/exit-exams.service.js';
import { createPlan, getPlanningOptions, submitPlan } from '../src/modules/graduation_plans/graduation_plans.service.js';

const ADVISOR_EMAIL = 'advisor@guc.edu.eg';
const CURRENT_SEMESTER = 9;
const PASS_GRADES = ['A', 'A-', 'B+', 'B', 'A-', 'B+'];
// Language courses have no recommended semester: taken in semesters 1-4 (as in evaluation.seed.js)
const LANGUAGE_COURSES = { 1: ['AS 102', 'DE 101'], 2: ['SM 101', 'DE 202'], 3: ['DE 303', 'RPW 401'], 4: ['DE 404', 'CPS 402'] };
// Taken early: every CSEN semester-9 core course (read from the catalogue) in semester 7 (Winter),
// and 4 Winter electives in semester 8
const EARLY_ELECTIVES = ['CSEN 905', 'CSEN 907', 'CSEN 909', 'DMET 905'];

const STUDENTS = [
  {
    profile: { fullName: 'Omar Khaled', gucEmail: 'omar.khaled.2101@student.guc.edu.eg', studentId: '52-2101' },
    failed: { code: 'CSEN 701', grade: 'F' },
    submitPlan: false,
  },
  {
    profile: { fullName: 'Mariam Fouad', gucEmail: 'mariam.fouad.2102@student.guc.edu.eg', studentId: '52-2102' },
    failed: { code: 'CSEN 703', grade: 'FF' },
    submitPlan: false,
  },
];

// Winter 2026/2027 is the running term (the current semester); earlier semesters alternate Spring/Winter back
function termOfSemester(semester) {
  const back = CURRENT_SEMESTER - semester;
  const startYear = 2026 - Math.ceil(back / 2);
  return { academicYear: `${startYear}/${startYear + 1}`, season: back % 2 === 1 ? 'Spring' : 'Winter' };
}

const asUser = (u) => ({ id: String(u._id), name: u.fullName, email: u.gucEmail, role: u.role });

function transcript(courses, failed) {
  const byCode = new Map(courses.map((c) => [c.code, c]));
  const coreOf = (semester) =>
    courses
      .filter((c) => c.courseType !== 'elective' && c.recommendedFor.some((r) => r.major === 'CSEN' && r.semester === semester))
      .map((c) => c.code)
      .sort();
  const early = { 7: coreOf(9), 8: EARLY_ELECTIVES };
  const entries = [];
  let n = 0;
  for (let semester = 1; semester < CURRENT_SEMESTER; semester++) {
    const codes = [...coreOf(semester), ...(LANGUAGE_COURSES[semester] ?? []), ...(early[semester] ?? [])];
    for (const code of codes) {
      const course = byCode.get(code);
      if (!course) throw new Error(`Course ${code} is missing: run seed/curriculum.seed.js first`);
      entries.push({
        course: course._id,
        courseCode: course.code,
        courseName: course.name,
        creditHours: course.creditHours,
        ...termOfSemester(semester),
        attempt: 'Regular',
        grade: code === failed.code ? failed.grade : PASS_GRADES[n++ % PASS_GRADES.length],
      });
    }
  }
  if (!entries.some((e) => e.courseCode === failed.code)) throw new Error(`${failed.code} is not a CSEN semester-1-8 course`);
  return entries;
}

// Every remaining core / humanities course except the failed one, each in the first plan term it
// fits: offered in that season, after its remaining prerequisites, within the term's hour limit
async function placeAllBut(advisor, studentId, failedCode) {
  const planning = await getPlanningOptions(asUser(advisor), studentId);
  const seasonOf = (season) => (season.startsWith('Summer') ? 'Summer' : season);
  const used = new Map(); // hour-limit name -> hours placed
  const termOf = new Map(); // course code -> index of its term
  const left = planning.remainingCourses.filter((c) => c.courseType !== 'elective' && c.courseCode !== failedCode);
  const remaining = new Set(left.map((c) => c.courseCode));
  const assignments = [];
  // Courses whose prerequisites are placed go first; repeat until nothing more fits
  for (let progress = true; progress; ) {
    progress = false;
    for (const course of left.filter((c) => !termOf.has(c.courseCode))) {
      const after = Math.max(-1, ...course.prerequisites.filter((p) => remaining.has(p.courseCode)).map((p) => termOf.get(p.courseCode) ?? Infinity));
      if (after === Infinity) continue;
      const index = planning.terms.findIndex((term, i) => {
        if (i <= after || !course.offeringSeasons.includes(seasonOf(term.season))) return false;
        const limit = planning.hourLimits.find((l) => l.places.includes(term.name));
        return !limit || (used.get(limit.name) ?? 0) + course.creditHours <= limit.maxHours;
      });
      if (index < 0) continue;
      const term = planning.terms[index];
      const limit = planning.hourLimits.find((l) => l.places.includes(term.name));
      if (limit) used.set(limit.name, (used.get(limit.name) ?? 0) + course.creditHours);
      termOf.set(course.courseCode, index);
      assignments.push({ courseCode: course.courseCode, academicYear: term.academicYear, season: term.season });
      progress = true;
    }
  }
  const unplaced = left.filter((c) => !termOf.has(c.courseCode)).map((c) => c.courseCode);
  if (unplaced.length) throw new Error(`could not place ${unplaced.join(', ')} in the plan terms`);
  return assignments;
}

async function seedStudent({ profile, failed, submitPlan: submit }, { courses, advisor, coordinator }) {
  const entries = transcript(courses, failed);
  const { gpa, completedHours } = summarizeOutcomes(entries);
  const fields = {
    ...profile,
    role: 'student',
    studentType: 'advising',
    faculty: 'MET',
    major: 'CSEN',
    currentSemester: CURRENT_SEMESTER,
    academicStanding: 'good_standing',
    advisingReasons: ['transfer'],
    isActive: true,
    gpa: Math.round(gpa * 100) / 100,
    advisorId: advisor._id,
    advisorHistory: [{ advisor: advisor._id, to: null }],
  };

  // Reset this student only
  let user = await User.findOne({ studentId: profile.studentId });
  if (user && !process.argv.includes('--reset')) {
    console.log(`exists ${user.studentId} ${user.fullName}: left as they are (run with --reset to start over)`);
    return;
  }
  if (user) {
    user.set(fields);
    await user.save();
    await Promise.all([
      AcademicRecord.deleteOne({ student: user._id }),
      GraduationPlan.deleteMany({ student: user._id }),
      ExitExamRequest.deleteMany({ student: user._id }),
    ]);
  } else {
    user = await User.create({ ...fields, password: 'Password1234!' });
  }
  await AcademicRecord.create({ student: user._id, studentId: user.studentId, entries });

  // The exit exam, through the module's own services (the same checks as the app)
  const course = courses.find((c) => c.code === failed.code);
  const request = await createRequest(asUser(advisor), {
    studentId: user.studentId,
    courseId: String(course._id),
    reason: 'no_valid_placement',
    explanation: `${failed.code} is offered in Winter only, and the next Winter comes after the student's last semester (10).`,
  });
  await decideRequest(asUser(coordinator), request.id ?? request._id, {
    decision: 'Approved',
    note: `Approved: ${failed.code} will be covered by an exit exam.`,
  });

  let planNote = 'no plan yet';
  if (submit) {
    const assignments = await placeAllBut(advisor, user.studentId, failed.code);
    const plan = await createPlan(asUser(advisor), { studentId: user.studentId, assignments, extraSemesters: 0 });
    await submitPlan(asUser(advisor), plan.id ?? plan._id);
    planNote = 'plan submitted (read-only)';
  }

  console.log(
    `done   ${user.studentId} ${user.fullName}: ${failed.code} ${failed.grade}, exit exam approved, ${planNote} ` +
      `(GPA ${gpa.toFixed(2)}, ${completedHours} h)`
  );
}

async function seed() {
  await connectDB();
  const courses = await Course.find({ deletedAt: null }).lean();
  if (!courses.length) throw new Error('No courses: run seed/curriculum.seed.js first');
  const advisor = await User.findOne({ gucEmail: ADVISOR_EMAIL, role: 'advisor' });
  if (!advisor) throw new Error(`${ADVISOR_EMAIL} is missing: run npm run seed:evaluation first`);
  const coordinator = await User.findOne({ role: 'coordinator', isActive: { $ne: false } });
  if (!coordinator) throw new Error('No Coordinator: run npm run seed:evaluation first');

  for (const student of STUDENTS) {
    try {
      await seedStudent(student, { courses, advisor, coordinator });
    } catch (err) {
      console.log(`failed ${student.profile.studentId}: ${err.message}`);
      process.exitCode = 1;
    }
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
