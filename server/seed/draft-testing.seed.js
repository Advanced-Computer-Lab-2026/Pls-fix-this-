// A student for testing the advising draft by hand (Team 5): Laila Farouk, 58-9001, CSEN semester 8,
// advised by Test Advisor (advisor@guc.edu.eg). Her transcript is built so every step can be tried:
//   - semesters 1-6 and the English courses all passed: eligible for the bachelor project (reqs 59-60)
//   - CSEN 701 failed (F) and CSEN 702 absent (FA) in semester 7: her two mandatory courses (reqs 61,
//     63), both offered in Winter 2026/2027
//   - Spring 2026/2027 offers the project (bachelor.seed.js) and two core courses and two humanities
//     she hasn't taken (CSEN 1001, CSEN 1003, HUMA 1001, HUMA 1002): the bachelor-semester extra hours
// Every run puts her back to the start: no schedule in Winter or Spring 2026/2027 (seats given back),
// no extra-hours or mandatory-removal requests. Password: Password1234!
// Run from server/ after bachelor.seed.js:  node seed/draft-testing.seed.js   (npm run seed:draft-testing)
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import Course from '../src/modules/courses/courses.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import CourseOffering from '../src/modules/courseOfferings/courseOfferings.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';
import { Schedule, ScheduleSlot } from '../src/modules/schedules/schedules.model.js';
import { ScheduleCourse } from '../src/modules/advisingSchedules/advisingSchedules.model.js';
import AcademicRecord from '../src/modules/academic-records/academic-records.model.js';
import ExtraHoursRequest from '../src/modules/extra-hours/extra-hours.model.js';
import MandatoryRemovalRequest from '../src/modules/mandatory-removals/mandatory-removals.model.js';
import FinancialRecord from '../src/modules/payments/financialRecord.model.js';
import Payment from '../src/modules/payments/payment.model.js';
import DeferredCharge from '../src/modules/payments/deferredCharge.model.js';

const PASSWORD = 'Password1234!';
const STUDENT = {
  fullName: 'Laila Farouk',
  gucEmail: 'laila.farouk@student.guc.edu.eg',
  studentId: '58-9001',
  role: 'student',
  studentType: 'advising',
  faculty: 'MET',
  major: 'CSEN',
  currentSemester: 8,
  academicStanding: 'good_standing',
  advisingReasons: ['failed_courses', 'unattended_courses'],
  isActive: true,
};
const ADVISOR_EMAIL = 'advisor@guc.edu.eg';
const TERMS = { winter: { season: 'Winter', academicYear: '2026/2027' }, spring: { season: 'Spring', academicYear: '2026/2027' } };

// The year and season each semester was taken in: semester 7 in Winter 2025/2026, counting back from
// it (she is in semester 8 now)
const TAKEN = {
  1: ['2022/2023', 'Winter'], 2: ['2022/2023', 'Spring'], 3: ['2023/2024', 'Winter'], 4: ['2023/2024', 'Spring'],
  5: ['2024/2025', 'Winter'], 6: ['2024/2025', 'Spring'], 7: ['2025/2026', 'Winter'],
};
// Passing grades, cycled so the transcript isn't all one grade (German scale: lower is better)
const PASS = ['A', 'B+', 'B', 'A-', 'C+', 'B-'];
// The two semester-7 courses that become mandatory
const MANDATORY = { 'CSEN 701': 'F', 'CSEN 702': 'FA' };
// Language and English courses (no recommended semester): when they were taken
const LANGUAGES = [
  ['AS 102', 1], ['DE 101', 1], ['SM 101', 2], ['DE 202', 2], ['DE 303', 3], ['RPW 401', 3], ['DE 404', 4], ['CPS 402', 4],
];
// Spring 2026/2027 courses for the bachelor semester, with their weekly meetings
const SPRING_COURSES = {
  'CSEN 1001': [['Lecture', 'Sun', '08:15', '09:45'], ['Tutorial', 'Sun', '10:00', '11:30']],
  'CSEN 1003': [['Lecture', 'Mon', '08:15', '09:45'], ['Tutorial', 'Mon', '10:00', '11:30']],
  'HUMA 1001': [['Lecture', 'Tue', '08:15', '09:45'], ['Tutorial', 'Tue', '10:00', '11:30']],
  'HUMA 1002': [['Lecture', 'Wed', '08:15', '09:45']],
};

await connectDB();

const advisor = await User.findOne({ gucEmail: ADVISOR_EMAIL, role: 'advisor' });
if (!advisor) throw new Error(`${ADVISOR_EMAIL} is missing: run the user seeds first`);
const admin = await User.findOne({ role: 'administrator' }).lean();
const terms = {};
for (const [key, t] of Object.entries(TERMS)) {
  terms[key] = await AcademicTerm.findOne(t).lean();
  if (!terms[key]) throw new Error(`${t.season} ${t.academicYear} is missing: run terms.seed.js first`);
}
if (!(await Course.exists({ code: 'BACH 800' }))) throw new Error('BACH 800 is missing: run bachelor.seed.js first');

// 1. The student (created, or put back as described above)
let student = await User.findOne({ gucEmail: STUDENT.gucEmail });
if (student) {
  await User.updateOne({ _id: student._id }, { $set: { ...STUDENT, advisorId: advisor._id } });
} else {
  student = await User.create({ ...STUDENT, advisorId: advisor._id, password: PASSWORD }); // hashed on save
}
console.log(`student    ${STUDENT.studentId} ${STUDENT.fullName}, CSEN semester 8, advisor ${advisor.fullName}`);

// 2. Her transcript: every CSEN course of semesters 1-7 (passed, except the two mandatory ones) and
//    the language courses
const courses = await Course.find({ deletedAt: null }).lean();
const byCode = new Map(courses.map((c) => [c.code, c]));
const csenSemester = (c) => c.recommendedFor?.find((r) => r.major === 'CSEN')?.semester ?? null;
const entry = (course, semester, grade, i) => ({
  course: course._id,
  courseCode: course.code,
  courseName: course.name,
  creditHours: course.creditHours,
  academicYear: TAKEN[semester][0],
  season: TAKEN[semester][1],
  attempt: 'Regular',
  grade: grade ?? PASS[i % PASS.length],
});
const entries = [];
courses
  .filter((c) => csenSemester(c) && csenSemester(c) <= 7 && c.courseType !== 'elective')
  .sort((a, b) => csenSemester(a) - csenSemester(b) || a.code.localeCompare(b.code))
  .forEach((c, i) => entries.push(entry(c, csenSemester(c), MANDATORY[c.code], i)));
LANGUAGES.forEach(([code, semester], i) => {
  const course = byCode.get(code);
  if (course) entries.push(entry(course, semester, undefined, i + 1));
});
await AcademicRecord.findOneAndUpdate(
  { student: student._id },
  { student: student._id, studentId: STUDENT.studentId, entries },
  { upsert: true, runValidators: true }
);
console.log(`transcript ${entries.length} courses; CSEN 701 F and CSEN 702 FA are the mandatory ones`);

// 3. Back to the start: no schedules (seats given back), no requests
const schedules = await Schedule.find({ student: student._id, termId: { $in: [terms.winter._id, terms.spring._id] } }).lean();
for (const schedule of schedules) {
  const taken = await ScheduleSlot.find({ scheduleId: schedule._id }).lean();
  for (const s of taken) await Slot.updateOne({ _id: s.slotId, assignedCount: { $gt: 0 } }, { $inc: { assignedCount: -1 } });
  await ScheduleSlot.deleteMany({ scheduleId: schedule._id });
  await ScheduleCourse.deleteMany({ scheduleId: schedule._id });
  await Schedule.deleteOne({ _id: schedule._id });
}
const requests = await ExtraHoursRequest.deleteMany({ student: student._id });
const removals = await MandatoryRemovalRequest.deleteMany({ student: student._id });
// the bills, payments and next-installment charges her extra hours made (Team 1); her wallet is kept
const bills = await FinancialRecord.deleteMany({ student: student._id });
await Payment.deleteMany({ student: student._id });
await DeferredCharge.deleteMany({ student: student._id });
console.log(
  `reset      ${schedules.length} schedule(s), ${requests.deletedCount} extra-hours request(s), ${bills.deletedCount} bill(s), ${removals.deletedCount} removal request(s) removed`
);

// 4. Spring 2026/2027: the bachelor-semester courses, published, with their meetings
for (const [code, meetings] of Object.entries(SPRING_COURSES)) {
  const course = byCode.get(code);
  if (!course) throw new Error(`${code} is missing: run curriculum.seed.js first`);
  let offering = await CourseOffering.findOne({ course: course._id, term: terms.spring._id, groupKeys: 'CSEN-10' });
  offering ??= await CourseOffering.create({
    course: course._id, term: terms.spring._id,
    eligibleGroups: [{ major: 'CSEN', semester: 10 }], groupKeys: ['CSEN-10'],
    status: 'published', publishedAt: new Date(), publishedBy: admin?._id, createdBy: admin?._id,
  });
  if (!(await Slot.exists({ offering: offering._id }))) {
    await Slot.insertMany(
      meetings.map(([type, day, startTime, endTime], i) => ({
        offering: offering._id, term: terms.spring._id, course: course._id,
        type, groupNumber: 1, ...(type === 'Lecture' ? {} : { lectureGroup: 1, major: 'CSEN' }),
        day, startTime, endTime, room: `C6.${201 + i}`, maxCapacity: type === 'Lecture' ? 120 : 30,
      }))
    );
  }
  console.log(`spring     ${code} offered, ${meetings.map((m) => `${m[0]} ${m[1]} ${m[2]}`).join(', ')}`);
}

await mongoose.disconnect();
console.log('\nLog in as advisor@guc.edu.eg (Password1234!) and open Advising students > Laila Farouk.');
