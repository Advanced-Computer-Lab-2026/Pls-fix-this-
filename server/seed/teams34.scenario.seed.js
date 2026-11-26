// One full test scenario for Teams 3 and 4, Sprint 1 and Sprint 2.
// Walkthrough (log in as -> do -> expect, for every requirement): docs/TEST_GUIDE_TEAMS_3_4.md
//
//   Team 3  Sprint 1: 16-23, 25, 26, 128      Sprint 2: 24, 43-48, 70, 75-79
//   Team 4  Sprint 1: 27-34, 49               Sprint 2: 35-42, 62, 71-74, 80-82
//
// Everything it makes is its own, so it never mixes with real data:
//   - accounts t34.*@guc.edu.eg / t34.*@student.guc.edu.eg (student IDs 99-34xxx), password Password1234!
//   - instructors t34.*@guc.edu.eg (instructors can't log in)
//   - courses "SCN nnn"
//   - terms in the academic years 2093/2094 and 2094/2095 (far in the future, so every deadline is open)
// What the guide asks you to create yourself (a term, SCN courses, offerings, templates...) lives in the
// same namespace, so running the seed again wipes that too and starts the scenario over.
// Nothing else in the database is read or changed, except: the advising students' transcripts list
// the CSEN core courses of semesters 1-4 as passed (read from the catalogue, not changed).
//
// Run from server/:
//   node seed/teams34.scenario.seed.js            fresh scenario (removes the old one first)
//   node seed/teams34.scenario.seed.js --remove   remove the scenario data only
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import Course from '../src/modules/courses/courses.model.js';
import { calcCreditHours } from '../src/modules/courses/courses.rules.js';
import CourseOffering from '../src/modules/courseOfferings/courseOfferings.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';
import Instructor from '../src/modules/courseOfferings/instructors.model.js';
import OfferingInstructor from '../src/modules/courseOfferings/offeringInstructors.model.js';
import AcademicRecord from '../src/modules/academic-records/academic-records.model.js';
import SchedulePreference from '../src/modules/schedule-preferences/schedule-preferences.model.js';
import ScheduleActivity from '../src/modules/activity-history/activity-history.model.js';
import {
  LectureGroup, LectureGroupSlot, TutorialGroup, TutorialGroupSlot, Schedule, ScheduleSlot,
} from '../src/modules/schedules/schedules.model.js';
import { ScheduleCourse } from '../src/modules/advisingSchedules/advisingSchedules.model.js';
import { SwapRequest } from '../src/modules/swaps/swaps.model.js';
import { SlotChangeRequest } from '../src/modules/slot-changes/slot-changes.model.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';

const PASSWORD = 'Password1234!';
const YEARS = ['2093/2094', '2094/2095']; // every term of the scenario (also the ones you create)
const SOURCE_TERM = { academicYear: '2093/2094', season: 'Winter' }; // last year's term: req 24 copies from it
const TERM = { academicYear: '2094/2095', season: 'Winter' }; // the term everything happens in
const COURSE_PREFIX = /^SCN\s*\d/i;
const EMAIL = /^t34\.[a-z0-9.]+@(student\.)?guc\.edu\.eg$/;

// ---------- accounts ----------
const STAFF = [
  { key: 'admin', fullName: 'T34 Administrator', gucEmail: 't34.admin@guc.edu.eg', role: 'administrator' },
  { key: 'coordinator', fullName: 'T34 Coordinator', gucEmail: 't34.coordinator@guc.edu.eg', role: 'coordinator' },
  { key: 'advisor', fullName: 'T34 Advisor', gucEmail: 't34.advisor@guc.edu.eg', role: 'advisor', inAdvisingSystem: true },
  { key: 'advisor2', fullName: 'T34 Other Advisor', gucEmail: 't34.advisor2@guc.edu.eg', role: 'advisor', inAdvisingSystem: true },
];
const student = (key, fullName, studentId, extra = {}) => ({
  key, fullName, studentId, gucEmail: `t34.${key}@student.guc.edu.eg`, role: 'student', faculty: 'MET',
  major: 'CSEN', currentSemester: 5, academicStanding: 'good_standing', studentType: 'normal', ...extra,
});
const advising = { studentType: 'advising', advisingReasons: ['failed_courses'] };
const STUDENTS = [
  // CSEN 5 normal students, already in the template L1 (T1, T2, T3): reqs 31-39, 49
  student('normal1', 'T34 Normal One', '99-34011'),
  student('normal2', 'T34 Normal Two', '99-34012'),
  student('normal3', 'T34 Normal Three', '99-34013'),
  // CSEN 3 normal students with no schedule yet: you assign them in req 30
  student('normal4', 'T34 Normal Four', '99-34014', { currentSemester: 3 }),
  student('normal5', 'T34 Normal Five', '99-34015', { currentSemester: 3 }),
  student('normal6', 'T34 Normal Six', '99-34016', { currentSemester: 3 }),
  student('dmet', 'T34 Dmet Student', '99-34017', { major: 'DMET', currentSemester: 3 }),
  // advising students (advisor t34.advisor unless said otherwise)
  student('advising1', 'T34 Advising One', '99-34001', advising), // no schedule: the draft flow (62, 70-80)
  student('advising2', 'T34 Advising Two', '99-34002', advising), // Ready for Student Review: 40-42, 81, 82
  student('advising3', 'T34 Advising Three', '99-34003', advising), // Ready + a pending slot change; advisor2's
];
const ADVISOR_OF = { advising1: 'advisor', advising2: 'advisor', advising3: 'advisor2' };

const INSTRUCTORS = [
  { name: 'Dr. T34 Lecturer', email: 't34.lecturer@guc.edu.eg' },
  { name: 'Eng. T34 Teaching Assistant', email: 't34.ta@guc.edu.eg' },
];

// GUC periods: 1 = 08:15-09:45, 2 = 10:00-11:30, 3 = 11:45-13:15, 4 = 13:45-15:15, 5 = 15:45-17:15
const P = { 1: ['08:15', '09:45'], 2: ['10:00', '11:30'], 3: ['11:45', '13:15'], 4: ['13:45', '15:15'], 5: ['15:45', '17:15'] };

// ---------- courses ----------
// sections: [type, groupNumber, day, period, extra]; offering: where and how it is offered
// recommended: the curriculum (only SCN 50x are in it, so only they appear as eligible for advising students)
const COURSES = [
  // Catalogue only (Team 3, reqs 18-21): SCN 101 is the prerequisite of SCN 102
  { code: 'SCN 101', name: 'Scenario Programming Basics', type: 'core', hours: [2, 2, 2] },
  { code: 'SCN 102', name: 'Scenario Data Structures', type: 'core', hours: [2, 2, 0], prerequisites: ['SCN 101'] },
  // Req 20: the course you edit (its upcoming offering is offered for adjusting). Used by nothing else,
  // so changing its hours can't break a later step. Offered to DMET 9 only, so it never shows up in
  // the CSEN templates or the advising picker.
  {
    code: 'SCN 220', name: 'Scenario Signals and Systems', type: 'core', hours: [2, 2, 0],
    offering: { term: 'main', status: 'draft', groups: [{ major: 'DMET', semester: 9 }] },
    sections: [['Lecture', 1, 'Mon', 5], ['Tutorial', 1, 'Wed', 3]],
  },
  // No offering anywhere: you create it in req 22
  { code: 'SCN 201', name: 'Scenario Databases', type: 'core', hours: [2, 2, 2] },
  // Draft offerings for CSEN 3 in the term: you publish them (27) and build a template from them (28-30)
  {
    code: 'SCN 211', name: 'Scenario Operating Systems', type: 'core', hours: [2, 2, 0],
    offering: { term: 'main', status: 'draft', groups: [{ major: 'CSEN', semester: 3 }] },
    sections: [['Lecture', 1, 'Sun', 1], ['Tutorial', 1, 'Sun', 2], ['Tutorial', 2, 'Mon', 2]],
  },
  {
    code: 'SCN 212', name: 'Scenario Computer Architecture', type: 'core', hours: [2, 2, 0],
    offering: { term: 'main', status: 'draft', groups: [{ major: 'CSEN', semester: 3 }] },
    sections: [
      ['Lecture', 1, 'Sun', 3],
      ['Tutorial', 1, 'Mon', 1, { maxCapacity: 2 }], // 2 seats: the 3rd student assigned is refused (req 30)
      ['Tutorial', 2, 'Mon', 2], // same time as SCN 211 Tutorial 2: a clash inside one group (req 28)
    ],
  },
  // Offered last year only: req 24 copies them into this term. SCN 301 Lecture 1 (Wed 08:15, room
  // S34.WED1) meets SCN 502 Tutorial 2 of this term in the same room: the copy flags that one conflict
  {
    code: 'SCN 301', name: 'Scenario Compilers', type: 'core', hours: [2, 2, 0],
    offering: { term: 'source', status: 'published', groups: [{ major: 'CSEN', semester: 7 }] },
    sections: [['Lecture', 1, 'Wed', 1], ['Tutorial', 1, 'Wed', 2]],
  },
  {
    code: 'SCN 302', name: 'Scenario Machine Learning', type: 'elective', hours: [2, 2, 0],
    offering: { term: 'source', status: 'published', groups: [{ major: 'CSEN', semester: 7 }] },
    sections: [['Lecture', 1, 'Thu', 4], ['Tutorial', 1, 'Thu', 5]],
  },
  // The CSEN 5 normal students' courses (template L1 with T1-T3 is made below)
  {
    code: 'SCN 401', name: 'Scenario Theory of Computation', type: 'core', hours: [2, 2, 0], template: true,
    offering: { term: 'main', status: 'published', groups: [{ major: 'CSEN', semester: 5 }] },
    sections: [['Lecture', 1, 'Sat', 3], ['Tutorial', 1, 'Sun', 3], ['Tutorial', 2, 'Mon', 4], ['Tutorial', 3, 'Tue', 3]],
  },
  {
    code: 'SCN 402', name: 'Scenario Software Engineering', type: 'core', hours: [2, 2, 0], template: true,
    offering: { term: 'main', status: 'published', groups: [{ major: 'CSEN', semester: 5 }] },
    sections: [['Lecture', 1, 'Sat', 4], ['Tutorial', 1, 'Sun', 4], ['Tutorial', 2, 'Mon', 5], ['Tutorial', 3, 'Tue', 4]],
  },
  // The advising students' courses (in the CSEN curriculum)
  {
    // semester 7 (a Winter semester): a Winter-only course recommended for an even (Spring) semester
    // breaks Team 3's course rules, and then every edit of it is refused (even a new code)
    code: 'SCN 501', name: 'Scenario Computer Networks', type: 'core', hours: [2, 2, 2], recommended: [{ major: 'CSEN', semester: 7 }],
    offering: { term: 'main', status: 'published', groups: [{ major: 'CSEN', semester: 7 }] },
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
    code: 'SCN 502', name: 'Scenario Software Security', type: 'elective', hours: [2, 2, 0], recommended: [{ major: 'CSEN', semester: 5 }],
    offering: { term: 'main', status: 'published', groups: [{ major: 'CSEN', semester: 5 }] },
    sections: [
      ['Lecture', 1, 'Sat', 2],
      ['Tutorial', 1, 'Sun', 2], // same time as SCN 501 Tutorial 1: a clash (reqs 75-76)
      ['Tutorial', 2, 'Wed', 1],
    ],
  },
  {
    // 28 credit hours from real hours (14 + 14), so editing the course keeps 28: credit hours are always
    // recalculated from the hours on an edit (a stored 28 on 2 + 2 hours became 4 after any edit)
    code: 'SCN 503', name: 'Scenario Graduation Project', type: 'core', hours: [14, 14, 0], recommended: [{ major: 'CSEN', semester: 7 }],
    offering: { term: 'main', status: 'published', groups: [{ major: 'CSEN', semester: 7 }] },
    sections: [['Lecture', 1, 'Thu', 1], ['Tutorial', 1, 'Thu', 2]],
  },
  {
    // in the CSEN curriculum, but this term offered to DMET only: "No offering for CSEN this term" (req 71)
    code: 'SCN 504', name: 'Scenario Computer Graphics', type: 'core', hours: [2, 2, 0],
    recommended: [{ major: 'CSEN', semester: 7 }, { major: 'DMET', semester: 7 }],
    offering: { term: 'main', status: 'published', groups: [{ major: 'DMET', semester: 7 }] },
    sections: [['Lecture', 1, 'Mon', 1], ['Tutorial', 1, 'Mon', 2, { major: 'DMET' }]],
  },
];

// The advising students who are already Ready for Student Review: which sections they have
const READY_SCHEDULES = {
  advising2: { 'SCN 501': ['Lecture 1', 'Tutorial 1', 'Lab 1'], 'SCN 502': ['Lecture 1', 'Tutorial 2'] },
  advising3: { 'SCN 501': ['Lecture 1', 'Tutorial 2', 'Lab 2'], 'SCN 502': ['Lecture 1', 'Tutorial 2'] },
};

// ---------- clean-up: only the scenario's data ----------
async function removeScenario() {
  const users = await User.find({ gucEmail: EMAIL }).select('_id').lean();
  const userIds = users.map((u) => u._id);
  const terms = await AcademicTerm.find({ academicYear: { $in: YEARS } }).select('_id').lean();
  const termIds = terms.map((t) => t._id);
  const courses = await Course.find({ code: COURSE_PREFIX }).select('_id').lean();
  const courseIds = courses.map((c) => c._id);

  const schedules = await Schedule.find({ $or: [{ student: { $in: userIds } }, { termId: { $in: termIds } }] }).select('_id').lean();
  const scheduleIds = schedules.map((s) => s._id);
  await ScheduleSlot.deleteMany({ scheduleId: { $in: scheduleIds } });
  await ScheduleCourse.deleteMany({ scheduleId: { $in: scheduleIds } });
  await ScheduleActivity.deleteMany({ schedule: { $in: scheduleIds } });
  await Schedule.deleteMany({ _id: { $in: scheduleIds } });
  await SlotChangeRequest.deleteMany({ $or: [{ student: { $in: userIds } }, { termId: { $in: termIds } }] });
  await SwapRequest.deleteMany({ student: { $in: userIds } });
  await Notification.deleteMany({ user: { $in: userIds } });
  await AcademicRecord.deleteMany({ student: { $in: userIds } });
  await SchedulePreference.deleteMany({ student: { $in: userIds } });

  const lectureGroups = await LectureGroup.find({ termId: { $in: termIds } }).select('_id').lean();
  const lectureGroupIds = lectureGroups.map((g) => g._id);
  const tutorialGroups = await TutorialGroup.find({ lectureGroupId: { $in: lectureGroupIds } }).select('_id').lean();
  await TutorialGroupSlot.deleteMany({ tutorialGroupId: { $in: tutorialGroups.map((g) => g._id) } });
  await TutorialGroup.deleteMany({ _id: { $in: tutorialGroups.map((g) => g._id) } });
  await LectureGroupSlot.deleteMany({ lectureGroupId: { $in: lectureGroupIds } });
  await LectureGroup.deleteMany({ _id: { $in: lectureGroupIds } });

  const offerings = await CourseOffering.find({ $or: [{ course: { $in: courseIds } }, { term: { $in: termIds } }] }).select('_id').lean();
  const offeringIds = offerings.map((o) => o._id);
  await Slot.deleteMany({ $or: [{ offering: { $in: offeringIds } }, { term: { $in: termIds } }] });
  await OfferingInstructor.deleteMany({ offering: { $in: offeringIds } });
  await CourseOffering.deleteMany({ _id: { $in: offeringIds } });
  await Course.deleteMany({ _id: { $in: courseIds } });
  await AcademicTerm.deleteMany({ _id: { $in: termIds } });
  await Instructor.deleteMany({ email: EMAIL });
  await User.deleteMany({ _id: { $in: userIds } });
  console.log(`Removed the scenario: ${userIds.length} accounts, ${courseIds.length} SCN courses, ${termIds.length} terms, ${scheduleIds.length} schedules`);
}

// ---------- create ----------
const termDates = (year) => ({
  startDate: `${year}-09-10`, endDate: `${year + 1}-01-31`, teachingStartDate: `${year}-09-20`, teachingEndDate: `${year + 1}-01-10`,
  registrationStartDate: `${year}-08-20`, registrationEndDate: `${year}-09-05`, advisingDeadline: `${year}-09-25`, swapDeadline: `${year}-09-30`,
});

async function createScenario() {
  // Accounts (the User model hashes the password)
  const by = {};
  for (const { key, ...data } of [...STAFF, ...STUDENTS]) by[key] = await User.create({ ...data, password: PASSWORD, isActive: true });
  for (const [studentKey, advisorKey] of Object.entries(ADVISOR_OF)) {
    await User.updateOne({ _id: by[studentKey]._id }, { $set: { advisorId: by[advisorKey]._id } });
  }
  const instructors = await Instructor.insertMany(INSTRUCTORS);

  const terms = {
    source: await AcademicTerm.create({ ...SOURCE_TERM, ...termDates(2093) }),
    main: await AcademicTerm.create({ ...TERM, ...termDates(2094) }),
  };

  // Courses, offerings and their sections
  const courses = {};
  const slots = {}; // 'SCN 501|Tutorial 1' -> slot
  for (const c of COURSES) {
    const [lectureHours, tutorialHours, labHours] = c.hours;
    const prerequisites = (c.prerequisites ?? []).map((code) => courses[code]._id);
    courses[c.code] = await Course.create({
      code: c.code, name: c.name, courseType: c.type, faculty: 'MET', lectureHours, tutorialHours, labHours,
      creditHours: c.credit ?? calcCreditHours({ lectureHours, tutorialHours, labHours }),
      recommendedFor: c.recommended ?? [], offeringSeasons: ['Winter'], prerequisites,
    });
    if (!c.offering) continue;

    const term = terms[c.offering.term];
    const published = c.offering.status === 'published';
    const offering = await CourseOffering.create({
      course: courses[c.code]._id, term: term._id, eligibleGroups: c.offering.groups,
      groupKeys: c.offering.groups.map((g) => `${g.major}-${g.semester}`), createdBy: by.admin._id,
      status: c.offering.status, ...(published ? { publishedAt: new Date(), publishedBy: by.admin._id } : {}),
    });
    await OfferingInstructor.insertMany(instructors.map((i) => ({ offering: offering._id, instructor: i._id })));
    const defaultMajor = c.offering.groups[0].major;
    for (const [type, groupNumber, day, period, extra = {}] of c.sections) {
      const lecture = type === 'Lecture';
      slots[`${c.code}|${type} ${groupNumber}`] = await Slot.create({
        offering: offering._id, term: term._id, course: courses[c.code]._id, type, groupNumber, day,
        startTime: P[period][0], endTime: P[period][1], room: `S34.${day.toUpperCase()}${period}`,
        instructor: lecture ? instructors[0]._id : instructors[1]._id,
        maxCapacity: 30, assignedCount: 0, ...(lecture ? {} : { lectureGroup: 1, major: defaultMajor }), ...extra,
      });
    }
  }
  const seat = async (slot) => Slot.updateOne({ _id: slot._id }, { $inc: { assignedCount: 1 } });

  // The CSEN 5 template: lecture group L1 with tutorial groups T1-T3 (all published), and
  // normal1/2/3 assigned to T1/T2/T3 (Processed)
  const lectureGroup = await LectureGroup.create({ termId: terms.main._id, major: 'CSEN', semester: 5, lectureGroupNum: 1 });
  const templateCourses = COURSES.filter((c) => c.template).map((c) => c.code);
  await LectureGroupSlot.insertMany(templateCourses.map((code) => ({ lectureGroupId: lectureGroup._id, slotId: slots[`${code}|Lecture 1`]._id })));
  for (const [i, key] of ['normal1', 'normal2', 'normal3'].entries()) {
    const n = i + 1;
    const group = await TutorialGroup.create({ lectureGroupId: lectureGroup._id, tutorialNum: n, status: 'Published' });
    await TutorialGroupSlot.insertMany(templateCourses.map((code) => ({ tutorialGroupId: group._id, slotId: slots[`${code}|Tutorial ${n}`]._id })));
    const schedule = await Schedule.create({
      student: by[key]._id, termId: terms.main._id, studentType: 'normal', tutorialGroupId: group._id,
      status: 'Processed', version: 1, processedAt: new Date(), createdBy: by.coordinator._id, updatedBy: by.coordinator._id,
    });
    const mine = templateCourses.flatMap((code) => [slots[`${code}|Lecture 1`], slots[`${code}|Tutorial ${n}`]]);
    await ScheduleSlot.insertMany(mine.map((s) => ({ scheduleId: schedule._id, slotId: s._id })));
    for (const s of mine) await seat(s);
  }

  // Advising students: transcript with every CSEN core course of semesters 1-4 passed (so nothing is
  // mandatory and Ready for review isn't blocked), and preferences for the term
  const earlier = await Course.find({
    deletedAt: null, courseType: { $ne: 'elective' }, recommendedFor: { $elemMatch: { major: 'CSEN', semester: { $lt: 5 } } },
  }).lean();
  for (const key of Object.keys(ADVISOR_OF)) {
    await AcademicRecord.create({
      student: by[key]._id, studentId: by[key].studentId,
      entries: earlier.map((c) => ({
        course: c._id, courseCode: c.code, courseName: c.name, creditHours: c.creditHours,
        academicYear: '2092/2093', season: 'Winter', attempt: 'Regular', grade: 'B',
      })),
    });
  }
  await SchedulePreference.create({
    student: by.advising1._id, studentId: by.advising1.studentId, term: terms.main._id,
    daysOff: [{ day: 'Thursday', priority: 1 }], note: 'Mornings please; Thursday off if possible.', version: 1, submittedAt: new Date(),
  });

  // advising2 and advising3: schedules already Ready for Student Review
  const ready = {};
  for (const [key, picks] of Object.entries(READY_SCHEDULES)) {
    const advisor = by[ADVISOR_OF[key]];
    const schedule = await Schedule.create({
      student: by[key]._id, termId: terms.main._id, studentType: 'advising', status: 'Ready for Student Review',
      createdBy: advisor._id, updatedBy: advisor._id,
    });
    ready[key] = schedule;
    for (const [code, sections] of Object.entries(picks)) {
      const offering = slots[`${code}|Lecture 1`].offering;
      await ScheduleCourse.create({ scheduleId: schedule._id, course: courses[code]._id, offering, mandatory: false, addedBy: advisor._id });
      for (const section of sections) {
        await ScheduleSlot.create({ scheduleId: schedule._id, slotId: slots[`${code}|${section}`]._id });
        await seat(slots[`${code}|${section}`]);
      }
    }
  }
  // advising3 already asked to change a tutorial (so the staff list has a request from another advisor's student)
  await SlotChangeRequest.create({
    student: by.advising3._id, scheduleId: ready.advising3._id, termId: terms.main._id, courseId: courses['SCN 501']._id,
    componentType: 'Tutorial', currentSlotId: slots['SCN 501|Tutorial 2']._id, preferenceNote: 'Any tutorial on Sunday please',
  });

  console.log(`\nScenario ready in ${TERM.season} ${TERM.academicYear} (copy source: ${SOURCE_TERM.season} ${SOURCE_TERM.academicYear})`);
  console.log(`Password for every account: ${PASSWORD}`);
  for (const u of [...STAFF, ...STUDENTS]) {
    console.log(`  ${u.gucEmail.padEnd(38)} ${u.role}${u.studentType ? ` (${u.studentType}, ${u.major} ${u.currentSemester}, ${u.studentId})` : ''}`);
  }
  console.log(`  ${earlier.length} CSEN core courses of semesters 1-4 marked passed on the advising students' transcripts`);
  console.log('Guide: docs/TEST_GUIDE_TEAMS_3_4.md');
}

try {
  await connectDB();
  await removeScenario();
  if (!process.argv.includes('--remove')) await createScenario();
} catch (err) {
  console.error('Seeding failed:', err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
