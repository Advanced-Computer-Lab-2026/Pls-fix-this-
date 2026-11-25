// Test data for Team 4's draft-schedule and swap requirements, start to finish:
//   reqs 62, 71-74, 80 (advising draft), 75-78 (Team 3's slots, used by the draft), 37 (complete a swap).
// Walkthrough: docs/TEST_GUIDE_TEAM4_DRAFTS.md
//
// Everything it makes is its own, so it can't mix with real data:
//   - accounts t4.*@guc.edu.eg / t4.*@student.guc.edu.eg (student IDs 99-4xxxx), password Password1234!
//   - courses "TFX nnn", in its own far-future term, Winter 2090/2091
// Running it again deletes ONLY that test data (and whatever was done with it in the app: drafts,
// assigned slots, swap requests) and makes it fresh. Nothing else in the database is touched.
//
// Run from server/:
//   node seed/team4.drafts.seed.js            fresh test data
//   node seed/team4.drafts.seed.js --remove   remove the test data only
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import Course from '../src/modules/courses/courses.model.js';
import CourseOffering from '../src/modules/courseOfferings/courseOfferings.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';
import AcademicRecord from '../src/modules/academic-records/academic-records.model.js';
import SchedulePreference from '../src/modules/schedule-preferences/schedule-preferences.model.js';
import {
  LectureGroup, LectureGroupSlot, TutorialGroup, TutorialGroupSlot, Schedule, ScheduleSlot,
} from '../src/modules/schedules/schedules.model.js';
import { ScheduleCourse } from '../src/modules/advisingSchedules/advisingSchedules.model.js';
import { SwapRequest } from '../src/modules/swaps/swaps.model.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';

const PASSWORD = 'Password1234!';
const TERM = { academicYear: '2090/2091', season: 'Winter' };
const MAJOR = 'CSEN';
const SEMESTER = 5;
const COURSE_PREFIX = /^TFX /;
const EMAIL = /^t4\.[a-z0-9.]+@(student\.)?guc\.edu\.eg$/;

// ---------- accounts ----------
const STAFF = [
  { key: 'coordinator', fullName: 'T4 Coordinator', gucEmail: 't4.coordinator@guc.edu.eg', role: 'coordinator' },
  { key: 'advisor', fullName: 'T4 Advisor', gucEmail: 't4.advisor@guc.edu.eg', role: 'advisor', inAdvisingSystem: true },
  { key: 'advisor2', fullName: 'T4 Other Advisor', gucEmail: 't4.advisor2@guc.edu.eg', role: 'advisor', inAdvisingSystem: true },
];
const student = (key, fullName, gucEmail, studentId, studentType, extra = {}) => ({
  key, fullName, gucEmail, studentId, studentType, role: 'student', faculty: 'MET', major: MAJOR,
  currentSemester: SEMESTER, academicStanding: 'good_standing', ...extra,
});
const STUDENTS = [
  student('advising', 'T4 Advising Student', 't4.advising@student.guc.edu.eg', '99-40001', 'advising', { advisingReasons: ['failed_courses'] }),
  student('normal1', 'T4 Normal One', 't4.normal1@student.guc.edu.eg', '99-40011', 'normal'),
  student('normal2', 'T4 Normal Two', 't4.normal2@student.guc.edu.eg', '99-40012', 'normal'),
  student('normal3', 'T4 Normal Three', 't4.normal3@student.guc.edu.eg', '99-40013', 'normal'),
];

// ---------- courses for the advising draft (reqs 70-78) ----------
// GUC periods: 1 = 08:15-09:45, 2 = 10:00-11:30, 3 = 11:45-13:15, 4 = 13:45-15:15, 5 = 15:45-17:15
const P = { 1: ['08:15', '09:45'], 2: ['10:00', '11:30'], 3: ['11:45', '13:15'], 4: ['13:45', '15:15'], 5: ['15:45', '17:15'] };
// sections: [type, groupNumber, day, period, { maxCapacity, assignedCount }]
const DRAFT_COURSES = [
  {
    code: 'TFX 501', name: 'Test Computer Networks', type: 'core', hours: [2, 2, 2], credit: 4,
    recommended: [{ major: 'CSEN', semester: 6 }], groups: [{ major: 'CSEN', semester: 6 }],
    sections: [
      ['Lecture', 1, 'Sat', 1],
      ['Tutorial', 1, 'Sun', 2],
      ['Tutorial', 2, 'Mon', 3],
      ['Tutorial', 3, 'Wed', 4, { maxCapacity: 1, assignedCount: 1 }], // full (req 75)
      ['Lab', 1, 'Tue', 1],
      ['Lab', 2, 'Thu', 3],
    ],
  },
  {
    code: 'TFX 502', name: 'Test Software Security', type: 'elective', hours: [2, 2, 0], credit: 4,
    recommended: [{ major: 'CSEN', semester: 5 }], groups: [{ major: 'CSEN', semester: 5 }],
    sections: [
      ['Lecture', 1, 'Sat', 2],
      ['Tutorial', 1, 'Sun', 2], // same time as TFX 501 Tutorial 1: a clash (req 75/76)
      ['Tutorial', 2, 'Wed', 1],
    ],
  },
  {
    code: 'TFX 503', name: 'Test Graduation Project', type: 'core', hours: [2, 2, 0], credit: 28,
    recommended: [{ major: 'CSEN', semester: 7 }], groups: [{ major: 'CSEN', semester: 7 }],
    sections: [
      ['Lecture', 1, 'Thu', 1],
      ['Tutorial', 1, 'Thu', 2],
    ],
  },
  {
    // in the CSEN curriculum, but this term only offered to DMET: "No offering for CSEN this term"
    code: 'TFX 504', name: 'Test Computer Graphics', type: 'core', hours: [2, 2, 0], credit: 4,
    recommended: [{ major: 'CSEN', semester: 6 }, { major: 'DMET', semester: 6 }], groups: [{ major: 'DMET', semester: 6 }],
    sections: [
      ['Lecture', 1, 'Mon', 1],
      ['Tutorial', 1, 'Mon', 2, { major: 'DMET' }],
    ],
  },
];

// ---------- the normal students' template (req 37): one lecture group, three tutorial groups ----------
// Not in any curriculum (recommendedFor empty), so they never show as eligible for advising students.
const SWAP_COURSES = [
  { code: 'TFX 401', name: 'Test Swap Course A', lecture: ['Sat', 3], tutorials: [['Sun', 3], ['Mon', 4], ['Tue', 3]] },
  { code: 'TFX 402', name: 'Test Swap Course B', lecture: ['Sat', 4], tutorials: [['Sun', 4], ['Mon', 5], ['Tue', 4]] },
];

// ---------- clean-up: only the test data ----------
async function removeTestData() {
  const users = await User.find({ gucEmail: EMAIL }).select('_id').lean();
  const userIds = users.map((u) => u._id);
  const term = await AcademicTerm.findOne(TERM).lean();
  const courses = await Course.find({ code: COURSE_PREFIX }).select('_id').lean();
  const courseIds = courses.map((c) => c._id);

  const schedules = await Schedule.find({ $or: [{ student: { $in: userIds } }, ...(term ? [{ termId: term._id }] : [])] }).select('_id').lean();
  const scheduleIds = schedules.map((s) => s._id);
  await ScheduleSlot.deleteMany({ scheduleId: { $in: scheduleIds } });
  await ScheduleCourse.deleteMany({ scheduleId: { $in: scheduleIds } });
  await Schedule.deleteMany({ _id: { $in: scheduleIds } });
  await SwapRequest.deleteMany({ student: { $in: userIds } });
  await Notification.deleteMany({ user: { $in: userIds } });
  await AcademicRecord.deleteMany({ student: { $in: userIds } });
  await SchedulePreference.deleteMany({ student: { $in: userIds } });

  if (term) {
    const lectureGroups = await LectureGroup.find({ termId: term._id }).select('_id').lean();
    const tutorialGroups = await TutorialGroup.find({ lectureGroupId: { $in: lectureGroups.map((g) => g._id) } }).select('_id').lean();
    await TutorialGroupSlot.deleteMany({ tutorialGroupId: { $in: tutorialGroups.map((g) => g._id) } });
    await TutorialGroup.deleteMany({ _id: { $in: tutorialGroups.map((g) => g._id) } });
    await LectureGroupSlot.deleteMany({ lectureGroupId: { $in: lectureGroups.map((g) => g._id) } });
    await LectureGroup.deleteMany({ _id: { $in: lectureGroups.map((g) => g._id) } });
  }
  await Slot.deleteMany({ $or: [{ course: { $in: courseIds } }, ...(term ? [{ term: term._id }] : [])] });
  await CourseOffering.deleteMany({ $or: [{ course: { $in: courseIds } }, ...(term ? [{ term: term._id }] : [])] });
  await Course.deleteMany({ _id: { $in: courseIds } });
  if (term) await AcademicTerm.deleteOne({ _id: term._id });
  await User.deleteMany({ _id: { $in: userIds } });
  console.log(`Removed the test data: ${userIds.length} accounts, ${courseIds.length} courses, ${scheduleIds.length} schedules${term ? ', the test term' : ''}`);
}

// ---------- create ----------
async function createTestData() {
  // Accounts (the password is hashed by the User model)
  const byKey = {};
  for (const { key, ...data } of STAFF) byKey[key] = await User.create({ ...data, password: PASSWORD, isActive: true });
  for (const { key, ...data } of STUDENTS) byKey[key] = await User.create({ ...data, password: PASSWORD, isActive: true });
  await User.updateOne({ _id: byKey.advising._id }, { $set: { advisorId: byKey.advisor._id } });

  // The term: in the future, so its advising and swap deadlines are still open
  const term = await AcademicTerm.create({
    ...TERM,
    startDate: '2090-09-10', endDate: '2091-01-31', teachingStartDate: '2090-09-20', teachingEndDate: '2091-01-10',
    registrationStartDate: '2090-08-20', registrationEndDate: '2090-09-05', advisingDeadline: '2090-09-25', swapDeadline: '2090-09-30',
  });

  // The advising student's transcript: every core course of the CSEN curriculum before semester 5 passed,
  // so none of them shows up as a mandatory course (that would block Mark ready, req 80)
  const earlier = await Course.find({
    deletedAt: null, courseType: { $ne: 'elective' }, recommendedFor: { $elemMatch: { major: MAJOR, semester: { $lt: SEMESTER } } },
  }).lean();
  await AcademicRecord.create({
    student: byKey.advising._id,
    studentId: byKey.advising.studentId,
    entries: earlier.map((c) => ({
      course: c._id, courseCode: c.code, courseName: c.name, creditHours: c.creditHours,
      academicYear: '2088/2089', season: 'Winter', attempt: 'Regular', grade: 'B',
    })),
  });

  // The advising student's preferences for the term (req 62 shows them)
  await SchedulePreference.create({
    student: byKey.advising._id, studentId: byKey.advising.studentId, term: term._id,
    daysOff: [{ day: 'Thursday', priority: 1 }], note: 'Mornings please; Thursday off if possible.',
    version: 1, submittedAt: new Date(),
  });

  const admin = (await User.findOne({ role: 'administrator' }).select('_id').lean()) ?? byKey.coordinator;
  const slot = (offering, course, type, groupNumber, day, period, extra = {}) => ({
    offering: offering._id, term: term._id, course: course._id, type, groupNumber, lectureGroup: 1, day,
    startTime: P[period][0], endTime: P[period][1], room: `T4.${day.toUpperCase()}${period}`,
    maxCapacity: 30, assignedCount: 0, ...(type === 'Lecture' ? {} : { major: extra.major ?? MAJOR }), ...extra,
  });

  // Draft courses, each with one published offering and its sections
  for (const c of DRAFT_COURSES) {
    const [lectureHours, tutorialHours, labHours] = c.hours;
    const course = await Course.create({
      code: c.code, name: c.name, courseType: c.type, faculty: 'MET', creditHours: c.credit,
      lectureHours, tutorialHours, labHours, recommendedFor: c.recommended, offeringSeasons: ['Winter'], prerequisites: [],
    });
    const offering = await CourseOffering.create({
      course: course._id, term: term._id, eligibleGroups: c.groups, groupKeys: c.groups.map((g) => `${g.major}-${g.semester}`),
      status: 'published', publishedAt: new Date(), createdBy: admin._id,
    });
    await Slot.insertMany(c.sections.map(([type, n, day, period, extra]) => slot(offering, course, type, n, day, period, extra)));
  }

  // Swap courses + the template: lecture group L1 with tutorial groups T1-T3, all published
  const lectureGroup = await LectureGroup.create({ termId: term._id, major: MAJOR, semester: SEMESTER, lectureGroupNum: 1 });
  const tutorialGroups = [];
  for (let n = 1; n <= 3; n += 1) {
    tutorialGroups.push(await TutorialGroup.create({ lectureGroupId: lectureGroup._id, tutorialNum: n, status: 'Published' }));
  }
  const lectureSlots = [];
  const tutorialSlots = [[], [], []]; // per tutorial group
  for (const c of SWAP_COURSES) {
    const course = await Course.create({
      code: c.code, name: c.name, courseType: 'core', faculty: 'MET', creditHours: 4,
      lectureHours: 2, tutorialHours: 2, labHours: 0, recommendedFor: [], offeringSeasons: ['Winter'], prerequisites: [],
    });
    const offering = await CourseOffering.create({
      course: course._id, term: term._id, eligibleGroups: [{ major: MAJOR, semester: SEMESTER }], groupKeys: [`${MAJOR}-${SEMESTER}`],
      status: 'published', publishedAt: new Date(), createdBy: admin._id,
    });
    const lecture = await Slot.create(slot(offering, course, 'Lecture', 1, c.lecture[0], c.lecture[1], { assignedCount: 3 }));
    lectureSlots.push(lecture);
    for (const [i, [day, period]] of c.tutorials.entries()) {
      tutorialSlots[i].push(await Slot.create(slot(offering, course, 'Tutorial', i + 1, day, period, { assignedCount: 1 })));
    }
  }
  await LectureGroupSlot.insertMany(lectureSlots.map((s) => ({ lectureGroupId: lectureGroup._id, slotId: s._id })));
  for (const [i, group] of tutorialGroups.entries()) {
    await TutorialGroupSlot.insertMany(tutorialSlots[i].map((s) => ({ tutorialGroupId: group._id, slotId: s._id })));
  }

  // The normal students' processed schedules: normal1 in L1/T1, normal2 in L1/T2, normal3 in L1/T3
  for (const [i, key] of ['normal1', 'normal2', 'normal3'].entries()) {
    const schedule = await Schedule.create({
      student: byKey[key]._id, termId: term._id, studentType: 'normal', tutorialGroupId: tutorialGroups[i]._id,
      status: 'Processed', version: 1, processedAt: new Date(), createdBy: byKey.coordinator._id, updatedBy: byKey.coordinator._id,
    });
    await ScheduleSlot.insertMany([...lectureSlots, ...tutorialSlots[i]].map((s) => ({ scheduleId: schedule._id, slotId: s._id })));
  }

  console.log(`\nTest data ready in ${TERM.season} ${TERM.academicYear} (password for every account: ${PASSWORD})`);
  for (const u of [...STAFF, ...STUDENTS]) console.log(`  ${u.gucEmail.padEnd(36)} ${u.role}${u.studentType ? ` (${u.studentType})` : ''}`);
  console.log(`  ${earlier.length} earlier CSEN core courses marked passed on t4.advising's transcript`);
}

try {
  await connectDB();
  await removeTestData();
  if (!process.argv.includes('--remove')) await createTestData();
} catch (err) {
  console.error('Seeding failed:', err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
