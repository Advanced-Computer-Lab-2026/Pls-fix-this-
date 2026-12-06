// Demo for the Living plan (plan recovery): advising students with an ACCEPTED graduation plan that
// started before the running term, so each plan can be compared with what really happened.
// One student per scenario. Run after npm run seed:evaluation (needs the curriculum, the terms and
// the Test Advisor).
//
//   node seed/planRecovery.seed.js                         every scenario below
//   node seed/planRecovery.seed.js --only 52-2003          one student
//   node seed/planRecovery.seed.js --fail "CSEN 601"       Nadine (52-2001) with that course failed
//   node seed/planRecovery.seed.js --drop "CSEN 601"       Nadine with that course never taken
//
// Every student: CSEN, semester 7 during Winter 2026/2027, no Winter schedule (running-term courses
// count as in progress), assigned to Test Advisor. Password: Password1234!
// The accepted plan was made in Winter 2025/2026 (semester 5):
//   Spring 2025/2026 (6): the semester-6 courses       <- already graded
//   Winter 2026/2027 (7): the semester-7 courses       <- running (CSEN 702 needs CSEN 601)
//   Spring 2026/2027 (8): BACH 800, HUMA 1001, CSEN 1001 (the bachelor semester)
//   Winter 2027/2028 (9): DMET 901, CSEN 901, CSEN 903 + 2 electives
//   Spring 2027/2028 (10): HUMA 1002, CSEN 1002, CSEN 1003 + 2 electives
// Each run resets the student's record, accepted plan and saved recovery path. Other accounts are
// never touched.
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import Course from '../src/modules/courses/courses.model.js';
import AcademicRecord from '../src/modules/academic-records/academic-records.model.js';
import GraduationPlan from '../src/modules/graduation_plans/graduation_plans.model.js';
import PlanRecovery from '../src/modules/plan_recovery/plan_recovery.model.js';
import { summarizeOutcomes } from '../src/modules/academic-records/academic-records.rules.js';

// fail: graded F in Spring 2025/2026; drop: never taken; outsidePlan: failed (FA) but never in the
// plan (taken outside it); probation: lower credit-hour limits
const SCENARIOS = [
  { studentId: '52-2001', fullName: 'Nadine Sherif', fail: ['CSEN 601'],
    about: 'Failed CSEN 601; CSEN 702 (this term) needs it, so it is blocked' },
  { studentId: '52-2002', fullName: 'Youssef Tarek',
    about: 'On track: everything went as planned' },
  { studentId: '52-2003', fullName: 'Hana Mahmoud', drop: ['CSEN 601'],
    about: 'Never took CSEN 601: it must be done before the bachelor, so the bachelor is postponed' },
  { studentId: '52-2004', fullName: 'Ali Mansour', fail: ['MNGT 601'],
    about: 'Failed MNGT 601, a humanities course offered only in Spring (no Summer option)' },
  { studentId: '52-2005', fullName: 'Mariam Zaki', fail: ['CSEN 601', 'CSEN 602', 'CSEN 604'],
    about: '3 failed semester-6 courses: over the bachelor allowance of 2, so the bachelor waits' },
  { studentId: '52-2006', fullName: 'Karim Fathy', fail: ['CSEN 601', 'DMET 602'], probation: true,
    about: 'On probation (lower hour limits) with 2 failed courses' },
  { studentId: '52-2007', fullName: 'Laila Samy', outsidePlan: ['CSEN 603'],
    about: 'Failed CSEN 603 (FA) outside the plan: it was never placed in it' },
];

const BASE = {
  password: 'Password1234!',
  role: 'student',
  studentType: 'advising',
  faculty: 'MET',
  major: 'CSEN',
  currentSemester: 7,
  advisingReasons: ['transfer'],
  isActive: true,
};
const ADVISOR_EMAIL = 'advisor@guc.edu.eg';
const GRADES = ['A', 'A-', 'B+', 'B', 'A-', 'B+'];
const LANGUAGE_COURSES = { 1: ['AS 102', 'DE 101'], 2: ['SM 101', 'DE 202'], 3: ['DE 303', 'RPW 401'], 4: ['DE 404', 'CPS 402'] };

// The accepted plan's terms after the graded one (semester 7 onwards)
const LATER_TERMS = [
  { academicYear: '2026/2027', season: 'Winter', semester: 7 },
  { academicYear: '2026/2027', season: 'Spring', codes: ['BACH 800', 'HUMA 1001', 'CSEN 1001'] },
  { academicYear: '2027/2028', season: 'Winter', codes: ['DMET 901', 'CSEN 901', 'CSEN 903', 'CSEN 905', 'CSEN 907'] },
  { academicYear: '2027/2028', season: 'Spring', codes: ['HUMA 1002', 'CSEN 1002', 'CSEN 1003', 'CSEN 906', 'CSEN 908'] },
];

// Winter 2026/2027 is semester 7; earlier semesters alternate Spring / Winter back
function termOfSemester(semester) {
  const back = BASE.currentSemester - semester;
  const startYear = 2026 - Math.ceil(back / 2);
  return { academicYear: `${startYear}/${startYear + 1}`, season: back % 2 === 1 ? 'Spring' : 'Winter' };
}

const argValue = (flag) => {
  const index = process.argv.indexOf(flag);
  return index === -1 ? null : process.argv[index + 1];
};
const emailOf = (fullName) => `${fullName.toLowerCase().replace(/\s+/g, '.')}@student.guc.edu.eg`;

async function seedStudent(scenario, { courses, need, advisor, coordinator }) {
  const fail = new Set(scenario.fail ?? []);
  const drop = new Set(scenario.drop ?? []);
  const outsidePlan = new Set(scenario.outsidePlan ?? []);
  const semesterCourses = (semester) =>
    courses
      .filter((c) => c.courseType !== 'elective' && c.recommendedFor.some((r) => r.major === BASE.major && r.semester === semester))
      .map((c) => c.code)
      .sort();
  for (const code of [...fail, ...drop, ...outsidePlan]) {
    if (!semesterCourses(6).includes(code)) console.warn(`warning   ${code} is not a semester-6 CSEN course`);
  }

  // Her record: semesters 1-6 passed, except the scenario's courses
  const entries = [];
  let n = 0;
  for (let semester = 1; semester <= 6; semester++) {
    for (const code of [...semesterCourses(semester), ...(LANGUAGE_COURSES[semester] ?? [])]) {
      if (drop.has(code)) continue;
      const course = need(code);
      entries.push({
        course: course._id,
        courseCode: course.code,
        courseName: course.name,
        creditHours: course.creditHours,
        ...termOfSemester(semester),
        attempt: 'Regular',
        grade: fail.has(code) ? 'F' : outsidePlan.has(code) ? 'FA' : GRADES[n++ % GRADES.length],
      });
    }
  }

  const profile = {
    ...BASE,
    fullName: scenario.fullName,
    gucEmail: emailOf(scenario.fullName),
    studentId: scenario.studentId,
    academicStanding: scenario.probation ? 'probation' : 'good_standing',
    advisingReasons: scenario.probation ? ['probation'] : BASE.advisingReasons,
    gpa: Math.round(summarizeOutcomes(entries).gpa * 100) / 100,
    advisorId: advisor._id,
    advisorHistory: [{ advisor: advisor._id, to: null }],
  };
  let user = await User.findOne({ studentId: scenario.studentId });
  if (user) {
    if (user.gucEmail !== profile.gucEmail) {
      throw new Error(`${scenario.studentId} already belongs to ${user.fullName} (${user.gucEmail}): not touching it`);
    }
    const { password, ...rest } = profile; // eslint-disable-line no-unused-vars
    user.set(rest);
    await user.save();
  } else {
    user = await User.create(profile);
  }
  await AcademicRecord.deleteOne({ student: user._id });
  await AcademicRecord.create({ student: user._id, studentId: user.studentId, entries });

  // The accepted plan, exactly as it was accepted (whatever happened since)
  const toPlanned = (code) => {
    const course = need(code);
    return { courseCode: course.code, courseName: course.name, creditHours: course.creditHours, courseType: course.courseType };
  };
  const terms = [
    { ...termOfSemester(6), courses: semesterCourses(6).filter((code) => !outsidePlan.has(code)).map(toPlanned) },
    ...LATER_TERMS.map(({ academicYear, season, semester, codes }) => ({
      academicYear,
      season,
      courses: (codes ?? semesterCourses(semester)).map(toPlanned),
    })),
  ];
  await GraduationPlan.deleteMany({ student: user._id });
  await PlanRecovery.deleteMany({ student: user._id });
  await GraduationPlan.create({
    student: user._id,
    studentId: user.studentId,
    createdBy: advisor._id,
    extraSemesters: 0,
    status: 'Accepted',
    submittedAt: new Date('2026-01-05T10:00:00Z'),
    submittedBy: advisor._id,
    decision: { decidedBy: coordinator._id, decidedAt: new Date('2026-01-10T10:00:00Z'), responseNote: 'Accepted: on time, bachelor in semester 8.' },
    terms,
  });
  console.log(`seeded    ${user.studentId} ${user.fullName.padEnd(14)} ${profile.gucEmail.padEnd(38)} ${scenario.about}`);
}

async function seed() {
  await connectDB();
  const courses = await Course.find({ deletedAt: null }).lean();
  if (!courses.length) throw new Error('No courses: run seed/curriculum.seed.js first');
  const byCode = new Map(courses.map((c) => [c.code, c]));
  const need = (code) => {
    const course = byCode.get(code);
    if (!course) throw new Error(`Course ${code} is missing: run seed/curriculum.seed.js first`);
    return course;
  };
  const advisor = await User.findOne({ gucEmail: ADVISOR_EMAIL, role: 'advisor' });
  if (!advisor) throw new Error('Test Advisor is missing: run npm run seed:evaluation first');
  const coordinator = (await User.findOne({ role: 'coordinator', isActive: true })) ?? advisor;

  let scenarios = SCENARIOS;
  const only = argValue('--only');
  if (only) scenarios = scenarios.filter((s) => s.studentId === only);
  const failCode = argValue('--fail');
  const dropCode = argValue('--drop');
  if (failCode || dropCode) {
    scenarios = [{
      ...SCENARIOS[0],
      fail: failCode ? [failCode] : [],
      drop: dropCode ? [dropCode] : [],
      about: failCode ? `${failCode} failed` : `${dropCode} never taken`,
    }];
  }
  if (!scenarios.length) throw new Error(`No scenario for ${only}`);
  for (const scenario of scenarios) await seedStudent(scenario, { courses, need, advisor, coordinator });
}

try {
  await seed();
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
