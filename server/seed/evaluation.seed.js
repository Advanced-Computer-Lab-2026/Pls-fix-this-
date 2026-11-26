// The evaluation database (Req.xlsx, "Evaluation DB" tab): 10 advising students, every CS and DMET
// course with 10 electives, 5 advisors, 1 coordinator and 1 administrator. Also the academic terms
// and each advising student's transcript, which GPA, history, transcript and mandatory courses are
// calculated from.
//
// Run after the courses and terms exist:
//   node seed/wipe.js --yes        (only to start over: deletes everything)
//   npm run seed:evaluation         (curriculum, terms, instructors, this file, then normalStudents.seed.js)
// Only creates the accounts that are missing (same email); an existing account and its transcript
// are left exactly as they are, so running it again changes nothing.
//
// The first 10 advising students are the Evaluation DB tab's. The ones after them were added for the
// evaluation checklist: each shows one requirement's case from the start.
//
// Accounts: the checklist ones keep their documented passwords (docs/UI_PLAN_*.md); every other
// account uses Password1234!. david.hanna and lilian.eskaros are real inboxes, for the email features.
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import Course from '../src/modules/courses/courses.model.js';
import AcademicRecord from '../src/modules/academic-records/academic-records.model.js';
import { summarizeOutcomes } from '../src/modules/academic-records/academic-records.rules.js';

const PASSWORD = 'Password1234!';
const CHECKLIST_PASSWORD = 'Password1234!';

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
    advisor: 'test', grades: 'probation',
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
    advisor: 'two', grades: 'probation',
    overrides: { 'CSEN 403': [['F', 'Regular']] },
  },
  {
    fullName: 'Ahmed Tarek', gucEmail: 'ahmed.tarek@student.guc.edu.eg', studentId: '61-0874',
    major: 'CSEN', currentSemester: 3, academicStanding: 'good_standing', advisingReasons: ['undeclared_major'],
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
    advisor: 'hossam', grades: 'probation',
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

  // --- Added for the evaluation checklist ---------------------------------------------------------
  // Transcripts (reqs 54-56): a failed course passed in the first makeup, and one passed in the second
  {
    fullName: 'Ola Sameh', gucEmail: 'ola.sameh@student.guc.edu.eg', studentId: '58-3110',
    major: 'CSEN', currentSemester: 5, academicStanding: 'good_standing', advisingReasons: ['failed_courses'],
    advisor: 'test', grades: 'average',
    overrides: {
      'MATH 203': [['F', 'Regular'], ['F', 'First Makeup'], ['C', 'Second Makeup']],
      'PHYS 101': [['F', 'Regular'], ['C-', 'First Makeup']],
    },
  },
  // Drafts (reqs 62-80) and mandatory courses (61, 63, 64): two failed Winter courses, no Winter draft yet
  {
    fullName: 'Kenzy Ashraf', gucEmail: 'kenzy.ashraf@student.guc.edu.eg', studentId: '58-3130',
    major: 'CSEN', currentSemester: 5, academicStanding: 'good_standing', advisingReasons: ['failed_courses', 'unattended_courses'],
    advisor: 'test', grades: 'average',
    overrides: { 'CSEN 301': [['F', 'Regular']], 'MATH 301': [['FA', 'Regular']] },
  },
  // Bachelor project (reqs 59-60): semester 8 and NOT eligible (three failed courses of semesters 1-6)
  {
    fullName: 'Mostafa Kamal', gucEmail: 'mostafa.kamal@student.guc.edu.eg', studentId: '55-3120',
    major: 'CSEN', currentSemester: 8, academicStanding: 'good_standing', advisingReasons: ['failed_courses'],
    advisor: 'test', grades: 'average',
    overrides: { 'CSEN 301': [['F', 'Regular']], 'MATH 401': [['F', 'Regular']], 'CSEN 602': [['FF', 'Regular']] },
  },
  // Assign an advisor (req 14): an advising student with no advisor yet
  {
    fullName: 'Youssef Gamal', gucEmail: 'youssef.gamal@student.guc.edu.eg', studentId: '61-3001',
    major: 'CSEN', currentSemester: 3, academicStanding: 'good_standing', advisingReasons: ['transfer'],
    advisor: null, grades: 'strong',
  },
  // Extra hours and payments (reqs 83-102): semester 9, good standing, so up to 10 extra hours.
  // Two electives passed earlier; with the two of semester 9 that makes the four the degree needs.
  ...[
    ['Nadia Fares', 'nadia.fares', '52-3001', 'CSEN', 'test'],
    ['Kareem Lotfy', 'kareem.lotfy', '52-3002', 'CSEN', 'sara'],
    ['Rana Sobhy', 'rana.sobhy', '52-3003', 'DMET', 'hossam'],
    ['Adham Nabil', 'adham.nabil', '52-3004', 'DMET', 'nadine'],
    ['Hana Zaki', 'hana.zaki', '52-3005', 'CSEN', 'test'],
    ['Tarek Fouad', 'tarek.fouad', '52-3006', 'CSEN', 'two'],
  ].map(([fullName, user, studentId, major, advisor]) => ({
    fullName, gucEmail: `${user}@student.guc.edu.eg`, studentId, major, currentSemester: 9,
    academicStanding: 'good_standing', advisingReasons: ['transfer'], advisor, grades: 'strong',
    extras: { 8: ['CSEN 909', 'DMET 909'] },
  })),
  // Exit exams (reqs 108-109, 115): one remaining failed course (rejected request), and two (no request possible)
  {
    fullName: 'Sherif Hamdy', gucEmail: 'sherif.hamdy@student.guc.edu.eg', studentId: '52-3007',
    major: 'CSEN', currentSemester: 9, academicStanding: 'good_standing', advisingReasons: ['failed_courses'],
    advisor: 'test', grades: 'average', extras: { 8: ['CSEN 909', 'DMET 909'] },
    overrides: { 'CSEN 704': [['F', 'Regular']] },
  },
  {
    fullName: 'Nada Fawzy', gucEmail: 'nada.fawzy@student.guc.edu.eg', studentId: '52-3009',
    major: 'CSEN', currentSemester: 9, academicStanding: 'good_standing', advisingReasons: ['failed_courses'],
    advisor: 'test', grades: 'strong', extras: { 8: ['CSEN 909', 'DMET 909'] },
    overrides: { 'CSEN 703': [['F', 'Regular']] },
  },
  {
    fullName: 'Dina Mourad', gucEmail: 'dina.mourad@student.guc.edu.eg', studentId: '52-3008',
    major: 'CSEN', currentSemester: 9, academicStanding: 'good_standing', advisingReasons: ['failed_courses'],
    advisor: 'test', grades: 'average', extras: { 8: ['CSEN 909', 'DMET 909'] },
    overrides: { 'CSEN 701': [['F', 'Regular']], 'CSEN 704': [['F', 'Regular']] },
  },
  // Graduation plans (reqs 103-114): semester 9, bachelor project done, the four electives passed,
  // every remaining course fits in Spring 2026/2027 (semester 10). Plans seeded Accepted, Rejected, Draft.
  ...[
    ['Youssef Wael', 'youssef.wael', '52-3020'],
    ['Mai Hesham', 'mai.hesham', '52-3021'],
    ['Ali Samir', 'ali.samir', '52-3022'],
  ].map(([fullName, user, studentId]) => ({
    fullName, gucEmail: `${user}@student.guc.edu.eg`, studentId, major: 'CSEN', currentSemester: 9,
    academicStanding: 'good_standing', advisingReasons: ['transfer'], advisor: 'test', grades: 'strong',
    extras: { 7: ['DMET 905', 'DMET 907'], 8: ['CSEN 909', 'DMET 909'] },
  })),
];

// Staff added for the checklist: an advisor who is NOT in the advising system yet (req 11 adds them)
const EXTRA_STAFF = [
  { fullName: 'Mona Adel', gucEmail: 'mona.adel@guc.edu.eg', password: PASSWORD, role: 'advisor', inAdvisingSystem: false },
];

// Normal students (David Hanna and the others) are created by seed/normalStudents.seed.js

// --- Transcripts -------------------------------------------------------------------------------

// Regular grades cycle through these lists (German scale: 0.7 best, 5.0 worst)
const GRADE_CYCLES = {
  strong: ['A', 'A-', 'B+', 'A+', 'B', 'A-'],
  average: ['B', 'C+', 'B-', 'B+', 'C', 'B'],
  weak: ['D', 'C-', 'D+', 'D', 'C', 'D+'],
  // Passing grades whose GPA stays at 3.70 or above: the GUC probation line (req 59)
  probation: ['D', 'D+', 'D', 'C-', 'D', 'D+'],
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
      ...(student.extras?.[semester] ?? []),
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

// The account with this email, created when it is missing. Returns [user, created]
async function findOrCreate(data) {
  const existing = await User.findOne({ gucEmail: data.gucEmail });
  if (existing) return [existing, false];
  return [await createUser(data), true];
}

async function seed() {
  await connectDB();

  const courses = await Course.find({ deletedAt: null }).lean();
  if (courses.length === 0) throw new Error('No courses: run seed/curriculum.seed.js first (npm run seed:evaluation does).');
  const coursesByCode = new Map(courses.map((c) => [c.code, c]));

  const [admin] = await findOrCreate({ ...ADMIN, role: 'administrator' });
  const [coordinator] = await findOrCreate({ ...COORDINATOR, role: 'coordinator' });
  const advisors = {};
  for (const [key, data] of Object.entries(ADVISORS)) {
    [advisors[key]] = await findOrCreate({ ...data, role: 'advisor', inAdvisingSystem: true });
  }
  for (const data of EXTRA_STAFF) await findOrCreate(data);
  console.log(`staff     ${[admin, coordinator, ...Object.values(advisors)].map((u) => `${u.role}:${u.gucEmail}`).join(', ')}, ` +
    EXTRA_STAFF.map((u) => `${u.role}:${u.gucEmail} (not in the advising system)`).join(', '));

  const base = { role: 'student', faculty: 'MET', password: PASSWORD, isActive: true };
  let existing = 0;
  for (const s of ADVISING_STUDENTS) {
    const { advisor: advisorKey, grades, overrides, extras, ...fields } = s;
    if (await User.exists({ gucEmail: s.gucEmail })) {
      existing += 1;
      continue;
    }
    const entries = buildEntries(s, coursesByCode);
    const { gpa, completedHours } = summarizeOutcomes(entries);
    const advisor = advisorKey ? advisors[advisorKey] : null;
    const user = await createUser({
      ...base,
      ...fields,
      studentType: 'advising',
      // Kept equal to the GPA calculated from the transcript, so every screen shows the same figure
      gpa: Math.round(gpa * 100) / 100,
      advisorId: advisor?._id ?? null,
      advisorHistory: advisor ? [{ advisor: advisor._id, assignedBy: coordinator._id, to: null }] : [],
    });
    await AcademicRecord.create({ student: user._id, studentId: user.studentId, entries });
    console.log(
      `advising  ${user.studentId}  ${user.fullName.padEnd(16)} ${user.major} sem ${user.currentSemester}  ` +
        `${user.academicStanding.padEnd(13)} GPA ${gpa.toFixed(2)}  ${completedHours} h  ${entries.length} grades  -> ${advisor?.fullName ?? 'no advisor'}`
    );
  }
  if (existing) console.log(`exists    ${existing} advising students (left as they are)`);
}

try {
  await seed();
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
