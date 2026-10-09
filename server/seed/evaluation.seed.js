// The evaluation database (Req.xlsx, "Evaluation DB" tab): 10 advising students, every CS and DMET
// course with 10 electives, 5 advisors, 1 coordinator and 1 administrator. Also the academic terms
// and each advising student's transcript, which GPA, history, transcript and mandatory courses are
// calculated from.
//
// Run on an empty database, after the courses and terms exist:
//   node seed/wipe.js --yes        (only to start over: deletes everything)
//   npm run seed:evaluation         (curriculum.seed.js, terms.seed.js, createInstructors.js, then this file)
// It refuses to run if any user exists, so it never creates duplicates.
//
// Accounts: the checklist ones keep their documented passwords (docs/UI_PLAN_*.md); every other
// account uses Password123!. david.hanna and lilian.eskaros are real inboxes, for the email features.
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import Course from '../src/modules/courses/courses.model.js';
import AcademicRecord from '../src/modules/academic-records/academic-records.model.js';
import { summarizeOutcomes } from '../src/modules/academic-records/academic-records.rules.js';

const PASSWORD = 'Password123!';
const CHECKLIST_PASSWORD = 'Test1234!';

// --- Staff -------------------------------------------------------------------------------------

const ADMIN = { fullName: 'Test Admin', gucEmail: 'admin@guc.edu.eg', password: CHECKLIST_PASSWORD };
const COORDINATOR = { fullName: 'Test Coordinator', gucEmail: 'coordinator@guc.edu.eg', password: CHECKLIST_PASSWORD };
// Every advisor is in the advising system (the Advisors list and the advising filter show them)
const ADVISORS = {
  test: { fullName: 'Test Advisor', gucEmail: 'advisor@guc.edu.eg', password: CHECKLIST_PASSWORD },
  two: { fullName: 'Advisor 2', gucEmail: 'advisor2@guc.edu.eg', password: PASSWORD },
  sara: { fullName: 'Sara Mahmoud', gucEmail: 'sara.mahmoud@guc.edu.eg', password: PASSWORD },
  hossam: { fullName: 'Hossam Fawzy', gucEmail: 'hossam.fawzy@guc.edu.eg', password: PASSWORD },
  nadine: { fullName: 'Nadine Saleh', gucEmail: 'nadine.saleh@guc.edu.eg', password: PASSWORD },
};

// --- Students ----------------------------------------------------------------------------------

// grades: the level of the regular grades. overrides: courses with a different history, oldest
// attempt first ([grade, attempt]); a latest F is a failed course, a latest FA an unattended one.
const ADVISING_STUDENTS = [
  {
    fullName: 'Lilian Eskaros', gucEmail: 'lilian.eskaros@student.guc.edu.eg', studentId: '58-3012',
    major: 'DMET', currentSemester: 5, academicStanding: 'good_standing', advisingReasons: ['transfer'],
    advisor: 'test', grades: 'strong',
  },
  {
    fullName: 'Youssef Samir', gucEmail: 'youssef.samir@student.guc.edu.eg', studentId: '58-1003',
    major: 'CSEN', currentSemester: 3, academicStanding: 'good_standing',
    advisingReasons: ['failed_courses', 'unattended_courses'], advisor: 'test', grades: 'average',
    overrides: { 'PHYS 101': [['F', 'Regular']], 'CSEN 102': [['FA', 'Regular']] },
  },
  {
    fullName: 'Omar Hassan', gucEmail: 'omar.hassan@student.guc.edu.eg', studentId: '58-1001',
    major: 'CSEN', currentSemester: 5, academicStanding: 'probation', advisingReasons: ['probation'],
    advisor: 'test', grades: 'weak',
    overrides: { 'PHYS 101': [['F', 'Regular'], ['D', 'First Makeup']] },
  },
  {
    fullName: 'Nour Adel', gucEmail: 'nour.adel@student.guc.edu.eg', studentId: '58-1002',
    major: 'DMET', currentSemester: 4, academicStanding: 'good_standing', advisingReasons: ['failed_courses'],
    advisor: 'two', grades: 'average',
    overrides: { 'MATH 203': [['F', 'Regular'], ['F', 'First Makeup']] },
  },
  {
    fullName: 'Mariam Khaled', gucEmail: 'mariam.khaled@student.guc.edu.eg', studentId: '55-2041',
    major: 'CSEN', currentSemester: 7, academicStanding: 'probation', advisingReasons: ['probation', 'failed_courses'],
    advisor: 'two', grades: 'weak',
    overrides: { 'CSEN 403': [['F', 'Regular']] },
  },
  {
    fullName: 'Ahmed Tarek', gucEmail: 'ahmed.tarek@student.guc.edu.eg', studentId: '61-0874',
    major: 'CSEN', currentSemester: 2, academicStanding: 'good_standing', advisingReasons: ['undeclared_major'],
    advisor: 'sara', grades: 'strong',
  },
  {
    fullName: 'Salma Hany', gucEmail: 'salma.hany@student.guc.edu.eg', studentId: '52-1190',
    major: 'DMET', currentSemester: 9, academicStanding: 'good_standing', advisingReasons: ['unattended_courses'],
    advisor: 'sara', grades: 'strong',
    overrides: { 'DMET 703': [['FA', 'Regular']] },
  },
  {
    fullName: 'Karim Mostafa', gucEmail: 'karim.mostafa@student.guc.edu.eg', studentId: '55-3307',
    major: 'DMET', currentSemester: 6, academicStanding: 'probation', advisingReasons: ['probation', 'unattended_courses'],
    advisor: 'hossam', grades: 'weak',
    overrides: { 'DMET 501': [['FA', 'Regular'], ['FA', 'First Makeup']] },
  },
  {
    fullName: 'Habiba Youssef', gucEmail: 'habiba.youssef@student.guc.edu.eg', studentId: '61-2258',
    major: 'CSEN', currentSemester: 4, academicStanding: 'good_standing', advisingReasons: ['transfer'],
    advisor: 'hossam', grades: 'average',
  },
  {
    fullName: 'Mohamed Ashraf', gucEmail: 'mohamed.ashraf@student.guc.edu.eg', studentId: '52-0961',
    major: 'CSEN', currentSemester: 9, academicStanding: 'good_standing', advisingReasons: ['failed_courses'],
    advisor: 'nadine', grades: 'average',
    overrides: { 'CSEN 702': [['F', 'Regular']] },
  },
];

const NORMAL_STUDENTS = [
  {
    fullName: 'David Hanna', gucEmail: 'david.hanna@student.guc.edu.eg', studentId: '58-3001',
    major: 'CSEN', currentSemester: 5, academicStanding: 'good_standing', gpa: 1.9,
  },
];

// --- Transcripts -------------------------------------------------------------------------------

// Regular grades cycle through these lists (German scale: 0.7 best, 5.0 worst)
const GRADE_CYCLES = {
  strong: ['A', 'A-', 'B+', 'A+', 'B', 'A-'],
  average: ['B', 'C+', 'B-', 'B+', 'C', 'B'],
  weak: ['D', 'C-', 'D+', 'D', 'C', 'D+'],
};

// Language courses (no recommended semester in the curriculum): taken in semesters 1-4
const LANGUAGE_COURSES = { 1: ['AS 102', 'DE 101'], 2: ['SM 101', 'DE 202'], 3: ['DE 303', 'RPW 401'], 4: ['DE 404', 'CPS 402'] };

// Winter 2026/2027 is the running term: it is semester `current`. Semester k was taken
// (current - k) terms earlier, Winter and Spring alternating backwards.
function termOfSemester(semester, current) {
  const back = current - semester;
  const startYear = 2026 - Math.ceil(back / 2);
  return { academicYear: `${startYear}/${startYear + 1}`, season: back % 2 === 1 ? 'Spring' : 'Winter' };
}

// Every core course of the major's earlier semesters, plus the language courses, with grades
function buildEntries(student, coursesByCode) {
  const cycle = GRADE_CYCLES[student.grades];
  const entries = [];
  let n = 0;
  for (let semester = 1; semester < student.currentSemester; semester++) {
    const codes = [
      ...[...coursesByCode.values()]
        .filter((c) => c.courseType !== 'elective' && c.recommendedFor.some((r) => r.major === student.major && r.semester === semester))
        .map((c) => c.code)
        .sort(),
      ...(LANGUAGE_COURSES[semester] ?? []),
    ];
    const term = termOfSemester(semester, student.currentSemester);
    for (const code of codes) {
      const course = coursesByCode.get(code);
      if (!course) throw new Error(`Course ${code} is missing: run seed/curriculum.seed.js first`);
      const attempts = student.overrides?.[code] ?? [[cycle[n++ % cycle.length], 'Regular']];
      for (const [grade, attempt] of attempts) {
        entries.push({
          course: course._id,
          courseCode: course.code,
          courseName: course.name,
          creditHours: course.creditHours,
          ...term,
          attempt,
          grade,
        });
      }
    }
  }
  for (const code of Object.keys(student.overrides ?? {})) {
    if (!entries.some((e) => e.courseCode === code)) throw new Error(`${student.studentId}: ${code} is not in an earlier semester`);
  }
  return entries;
}

// --- Seed --------------------------------------------------------------------------------------

const createUser = (data) => User.create(data); // create() hashes the password in pre('save')

async function seed() {
  await connectDB();

  if (await User.estimatedDocumentCount()) {
    throw new Error('Users already exist. This seed builds a clean database: run node seed/wipe.js --yes first.');
  }
  const courses = await Course.find({ deletedAt: null }).lean();
  if (courses.length === 0) throw new Error('No courses: run seed/curriculum.seed.js first (npm run seed:evaluation does).');
  const coursesByCode = new Map(courses.map((c) => [c.code, c]));

  const admin = await createUser({ ...ADMIN, role: 'administrator' });
  const coordinator = await createUser({ ...COORDINATOR, role: 'coordinator' });
  const advisors = {};
  for (const [key, data] of Object.entries(ADVISORS)) {
    advisors[key] = await createUser({ ...data, role: 'advisor', inAdvisingSystem: true });
  }
  console.log(`staff     ${[admin, coordinator, ...Object.values(advisors)].map((u) => `${u.role}:${u.gucEmail}`).join(', ')}`);

  const base = { role: 'student', faculty: 'MET', password: PASSWORD, isActive: true };
  for (const s of ADVISING_STUDENTS) {
    const { advisor: advisorKey, grades, overrides, ...fields } = s;
    const entries = buildEntries(s, coursesByCode);
    const { gpa, completedHours } = summarizeOutcomes(entries);
    const advisor = advisors[advisorKey];
    const user = await createUser({
      ...base,
      ...fields,
      studentType: 'advising',
      // Kept equal to the GPA calculated from the transcript, so every screen shows the same figure
      gpa: Math.round(gpa * 100) / 100,
      advisorId: advisor._id,
      advisorHistory: [{ advisor: advisor._id, assignedBy: coordinator._id, to: null }],
    });
    await AcademicRecord.create({ student: user._id, studentId: user.studentId, entries });
    console.log(
      `advising  ${user.studentId}  ${user.fullName.padEnd(16)} ${user.major} sem ${user.currentSemester}  ` +
        `${user.academicStanding.padEnd(13)} GPA ${gpa.toFixed(2)}  ${completedHours} h  ${entries.length} grades  -> ${advisor.fullName}`
    );
  }
  for (const s of NORMAL_STUDENTS) {
    const user = await createUser({ ...base, ...s, studentType: 'normal' });
    console.log(`normal    ${user.studentId}  ${user.fullName}`);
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
