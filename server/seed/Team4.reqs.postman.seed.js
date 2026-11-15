// Standalone test data for the "ACL Team 4 - Reqs 62 71 72 73 74 80 37" Postman collection.
// It only touches data of its own and never edits another seed's data:
//   - accounts  t4x.*@guc.edu.eg / t4x.*@student.guc.edu.eg   (password Test1234!)
//   - courses   CSEN 931-938, CSEN 951, CSEN 953, DMET 931
//   - terms     Winter 2031/2032 (the test term) and Summer Round 1 2031/2032 (only for one offering)
// It needs NOTHING from the other seeds (no evaluation / teams34 / team4.sprint2 seed).
//
// Run from the server folder:
//   node seed/team4.reqs.postman.seed.js            create the data (safe to run again)
//   node seed/team4.reqs.postman.seed.js --reset    delete all of it and create it again: use this
//                                                   before every full run of the Postman collection
//                                                   (it also frees every seat the collection took)
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import Course from '../src/modules/courses/courses.model.js';
import CourseOffering from '../src/modules/courseOfferings/courseOfferings.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';
import OfferingInstructor from '../src/modules/courseOfferings/offeringInstructors.model.js';
import {
  LectureGroup, LectureGroupSlot, TutorialGroup, TutorialGroupSlot, Schedule, ScheduleSlot,
} from '../src/modules/schedules/schedules.model.js';
import { ScheduleCourse } from '../src/modules/advisingSchedules/advisingSchedules.model.js';
import { SwapRequest } from '../src/modules/swaps/swaps.model.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';
import RefreshToken from '../src/modules/auth/refreshToken.model.js';
import {
  createLectureGroup, createTutorialGroup, updateTutorialGroup, assignStudents,
} from '../src/modules/schedules/schedules.service.js';

const PASSWORD = 'Test1234!';
const YEAR = '2031/2032';
const TERM = { season: 'Winter', academicYear: YEAR };
const OTHER_TERM = { season: 'Summer Round 1', academicYear: YEAR };
const RESET = process.argv.includes('--reset');

// ---------- the data ----------
const STAFF = [
  { key: 'admin', role: 'administrator', fullName: 'T4X Admin', gucEmail: 't4x.admin@guc.edu.eg' },
  { key: 'coord', role: 'coordinator', fullName: 'T4X Coordinator', gucEmail: 't4x.coordinator@guc.edu.eg' },
  { key: 'adv', role: 'advisor', fullName: 'T4X Advisor One', gucEmail: 't4x.advisor1@guc.edu.eg', inAdvisingSystem: true },
  { key: 'adv2', role: 'advisor', fullName: 'T4X Advisor Two', gucEmail: 't4x.advisor2@guc.edu.eg', inAdvisingSystem: true },
];
const student = (o) => ({ role: 'student', faculty: 'MET', major: 'CSEN', academicStanding: 'good_standing', ...o });
const STUDENTS = [
  // advising students (their advisor is assigned below)
  student({ key: 'A', fullName: 'T4X Student A', gucEmail: 't4x.a@student.guc.edu.eg', studentId: '70-90001', studentType: 'advising', currentSemester: 3, advisor: 'adv' }),
  student({ key: 'P', fullName: 'T4X Student P Probation', gucEmail: 't4x.p@student.guc.edu.eg', studentId: '70-90002', studentType: 'advising', currentSemester: 5, academicStanding: 'probation', advisor: 'adv' }),
  student({ key: 'L', fullName: 'T4X Student L', gucEmail: 't4x.l@student.guc.edu.eg', studentId: '70-90003', studentType: 'advising', currentSemester: 5, advisor: 'adv' }),
  student({ key: 'N', fullName: 'T4X Student N', gucEmail: 't4x.n@student.guc.edu.eg', studentId: '70-90004', studentType: 'advising', currentSemester: 4, advisor: 'adv2' }),
  student({ key: 'rdy', fullName: 'T4X Student Ready', gucEmail: 't4x.ready@student.guc.edu.eg', studentId: '70-90005', studentType: 'advising', currentSemester: 4, advisor: 'adv' }),
  student({ key: 'off', fullName: 'T4X Student Deactivated', gucEmail: 't4x.deactivated@student.guc.edu.eg', studentId: '70-90006', studentType: 'advising', currentSemester: 4, advisor: 'adv', isActive: false }),
  // normal students (swap)
  student({ key: 'n1', fullName: 'T4X Normal One', gucEmail: 't4x.normal1@student.guc.edu.eg', studentId: '70-90011', studentType: 'normal', currentSemester: 5 }),
  student({ key: 'n2', fullName: 'T4X Normal Two', gucEmail: 't4x.normal2@student.guc.edu.eg', studentId: '70-90012', studentType: 'normal', currentSemester: 5 }),
];

// [code, name, major, recommended semester, lecture, tutorial, lab hours, offering status, term]
// credit hours = lecture + tutorial + lab (the same sum the course service saves)
const COURSES = [
  ['CSEN 931', 'T4X Course 931', 'CSEN', 3, 2, 2, 2, 'published'],
  ['CSEN 932', 'T4X Course 932', 'CSEN', 3, 2, 2, 0, 'published'],
  ['CSEN 933', 'T4X Course 933', 'CSEN', 4, 2, 2, 0, 'published'],
  ['CSEN 934', 'T4X Course 934', 'CSEN', 4, 2, 2, 2, 'published'],
  ['CSEN 935', 'T4X Course 935', 'CSEN', 5, 2, 2, 0, 'published'],
  ['CSEN 936', 'T4X Course 936', 'CSEN', 6, 2, 2, 0, 'published'],
  ['CSEN 937', 'T4X Course 937 (unpublished offering)', 'CSEN', 4, 2, 2, 0, 'draft'],
  ['CSEN 938', 'T4X Course 938 (mandatory: semester 1, never taken)', 'CSEN', 1, 2, 2, 0, 'published'],
  ['DMET 931', 'T4X Course DMET only', 'DMET', 3, 2, 2, 0, 'published'],
];
const SWAP_COURSES = [['CSEN 951', 6], ['CSEN 953', 4]];

// Unique (day, period) per slot, so no two slots of the data ever clash
const DAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'];
const PERIODS = [['08:15', '09:45'], ['10:00', '11:30'], ['11:45', '13:15'], ['13:45', '15:15'], ['15:45', '17:15']];
let cell = 0;
const nextCell = () => {
  const n = cell++;
  return { day: DAYS[n % DAYS.length], startTime: PERIODS[Math.floor(n / DAYS.length) % PERIODS.length][0], endTime: PERIODS[Math.floor(n / DAYS.length) % PERIODS.length][1] };
};

const log = (...a) => console.log(...a);
const count = async (label, p) => log(`${String((await p).deletedCount).padStart(5)}  ${label}`);

// ---------- reset ----------
async function reset() {
  const terms = await AcademicTerm.find({ academicYear: YEAR, season: { $in: [TERM.season, OTHER_TERM.season] } });
  const termIds = terms.map((t) => t._id);
  const users = await User.find({ gucEmail: /^t4x\..*@(student\.)?guc\.edu\.eg$/ }).select('_id');
  const userIds = users.map((u) => u._id);
  const codes = [...COURSES.map((c) => c[0]), ...SWAP_COURSES.map((c) => c[0])];
  log('Resetting the Team 4 Postman test data');

  const scheduleIds = await Schedule.distinct('_id', { $or: [{ termId: { $in: termIds } }, { student: { $in: userIds } }] });
  await count('schedule courses', ScheduleCourse.deleteMany({ scheduleId: { $in: scheduleIds } }));
  await count('schedule slots', ScheduleSlot.deleteMany({ scheduleId: { $in: scheduleIds } }));
  await count('schedules', Schedule.deleteMany({ _id: { $in: scheduleIds } }));
  await count('swap requests', SwapRequest.deleteMany({ $or: [{ termId: { $in: termIds } }, { student: { $in: userIds } }] }));

  const lectureGroupIds = await LectureGroup.distinct('_id', { termId: { $in: termIds } });
  const tutorialGroupIds = await TutorialGroup.distinct('_id', { lectureGroupId: { $in: lectureGroupIds } });
  await count('tutorial group slots', TutorialGroupSlot.deleteMany({ tutorialGroupId: { $in: tutorialGroupIds } }));
  await count('tutorial groups', TutorialGroup.deleteMany({ _id: { $in: tutorialGroupIds } }));
  await count('lecture group slots', LectureGroupSlot.deleteMany({ lectureGroupId: { $in: lectureGroupIds } }));
  await count('lecture groups', LectureGroup.deleteMany({ _id: { $in: lectureGroupIds } }));

  const offeringIds = await CourseOffering.distinct('_id', { term: { $in: termIds } });
  await count('slots', Slot.deleteMany({ term: { $in: termIds } }));
  await count('offering instructor links', OfferingInstructor.deleteMany({ offering: { $in: offeringIds } }));
  await count('course offerings', CourseOffering.deleteMany({ _id: { $in: offeringIds } }));

  await count('notifications', Notification.deleteMany({ user: { $in: userIds } }));
  await count('refresh tokens', RefreshToken.deleteMany({ user: { $in: userIds } }));
  await count('courses', Course.deleteMany({ code: { $in: codes } }));
  await count('users', User.deleteMany({ _id: { $in: userIds } }));
  await count('terms', AcademicTerm.deleteMany({ _id: { $in: termIds } }));
}

// ---------- create ----------
const date = (s) => new Date(`${s}T00:00:00.000Z`);
async function ensureTerm(spec, dates) {
  return (await AcademicTerm.findOne(spec)) ?? AcademicTerm.create({ ...spec, ...dates });
}

async function main() {
  await connectDB();
  if (RESET) await reset();

  // 1. terms (all deadlines far in the future, so advising and swapping are open)
  const term = await ensureTerm(TERM, {
    startDate: date('2031-09-01'), endDate: date('2032-01-31'),
    teachingStartDate: date('2031-09-20'), teachingEndDate: date('2032-01-10'),
    registrationStartDate: date('2031-08-01'), registrationEndDate: date('2031-09-10'),
    advisingDeadline: date('2031-08-25'), swapDeadline: date('2031-10-15'),
  });
  const otherTerm = await ensureTerm(OTHER_TERM, {
    startDate: date('2032-06-01'), endDate: date('2032-07-15'),
    teachingStartDate: date('2032-06-05'), teachingEndDate: date('2032-07-10'),
    registrationStartDate: date('2032-05-01'), registrationEndDate: date('2032-06-03'),
    advisingDeadline: date('2032-05-20'), swapDeadline: date('2032-06-20'),
  });
  log(`terms     ${term.name} (${term._id}), ${otherTerm.name}`);

  // 2. accounts (create() hashes the password)
  const user = {};
  for (const data of [...STAFF, ...STUDENTS]) {
    const { key, advisor, ...fields } = data;
    let doc = await User.findOne({ gucEmail: fields.gucEmail });
    if (!doc) {
      doc = await User.create({
        ...fields, password: PASSWORD,
        ...(fields.role === 'student' && fields.studentType === 'advising' ? { advisingReasons: ['transfer'] } : {}),
      });
      log(`created   ${fields.role.padEnd(13)} ${fields.gucEmail}`);
    }
    user[key] = doc;
  }
  for (const s of STUDENTS.filter((x) => x.advisor)) {
    const doc = user[s.key];
    if (String(doc.advisorId ?? '') !== String(user[s.advisor]._id)) {
      doc.advisorId = user[s.advisor]._id;
      doc.advisorHistory = [{ advisor: user[s.advisor]._id, assignedBy: user.coord._id, assignedAt: new Date(), to: null }];
      await doc.save();
    }
  }

  // 3. courses, published offerings and slots
  const course = {}, offering = {}, slot = {};
  const makeCourse = async (code, name, major, semester, l, t, lab) => (
    (await Course.findOne({ code })) ?? Course.create({
      code, name, courseType: 'core', faculty: 'MET', lectureHours: l, tutorialHours: t, labHours: lab,
      creditHours: l + t + lab, recommendedFor: [{ major, semester }], offeringSeasons: ['Winter', 'Summer'], prerequisites: [],
    }));
  const makeOffering = async (c, theTerm, major, semester, status) => (
    (await CourseOffering.findOne({ course: c._id, term: theTerm._id })) ?? CourseOffering.create({
      course: c._id, term: theTerm._id, eligibleGroups: [{ major, semester }], groupKeys: [`${major}-${semester}`], status,
      ...(status === 'published' ? { publishedAt: new Date(), publishedBy: user.admin._id } : {}), createdBy: user.admin._id,
    }));
  let room = 0;
  const makeSlot = async (code, name, o, type, groupNumber, major, cell_, capacity = 25) => {
    room += 1;
    let s = await Slot.findOne({ offering: o._id, type, groupNumber });
    if (!s) {
      s = await Slot.create({
        offering: o._id, term: o.term, course: o.course, type, groupNumber,
        ...(type === 'Lecture' ? {} : { lectureGroup: 1, major }), ...cell_, room: `T4X.${room}`, maxCapacity: capacity,
      });
    }
    slot[`${code} ${name}`] = String(s._id);
  };

  for (const [code, name, major, semester, l, t, lab, status] of COURSES) {
    course[code] = await makeCourse(code, name, major, semester, l, t, lab);
    offering[code] = await makeOffering(course[code], term, major, semester, status);
    await makeSlot(code, 'L1', offering[code], 'Lecture', 1, major, nextCell());
    await makeSlot(code, 'T1', offering[code], 'Tutorial', 1, major, nextCell());
    await makeSlot(code, 'T2', offering[code], 'Tutorial', 2, major, nextCell());
    if (lab) await makeSlot(code, 'Lab1', offering[code], 'Lab', 1, major, nextCell());
  }
  // the same course in ANOTHER term (for the "offering of another term" test)
  const otherOffering = await makeOffering(course['CSEN 931'], otherTerm, 'CSEN', 3, 'published');

  // swap courses: same layout as the Team 4 sprint-2 seed (L1, two tutorial groups, labs)
  const SWAP = {
    'CSEN 951': [['L1', 'Lecture', 1, 'Sat', '10:00', '11:30'], ['T1', 'Tutorial', 1, 'Sun', '08:15', '09:45'], ['T2', 'Tutorial', 2, 'Sun', '11:45', '13:15'], ['Lab1', 'Lab', 1, 'Mon', '08:15', '09:45'], ['Lab2', 'Lab', 2, 'Mon', '13:45', '15:15']],
    'CSEN 953': [['L1', 'Lecture', 1, 'Sat', '11:45', '13:15'], ['T1', 'Tutorial', 1, 'Tue', '10:00', '11:30'], ['T2', 'Tutorial', 2, 'Tue', '11:45', '13:15']],
  };
  for (const [code, hours] of SWAP_COURSES) {
    course[code] = await makeCourse(code, `T4X Swap Course ${code.slice(-3)}`, 'CSEN', 5, 2, 2, hours - 4);
    offering[code] = await makeOffering(course[code], term, 'CSEN', 5, 'published');
    for (const [name, type, groupNumber, day, startTime, endTime] of SWAP[code]) {
      await makeSlot(code, name, offering[code], type, groupNumber, 'CSEN', { day, startTime, endTime });
    }
  }

  // 4. swap templates L1/T1 and L1/T2, both published, and the two normal students in them
  let lg = await LectureGroup.findOne({ termId: term._id, major: 'CSEN', semester: 5, lectureGroupNum: 1 });
  if (!lg) {
    const created = await createLectureGroup({
      termId: String(term._id), major: 'CSEN', semester: 5, lectureGroupNum: 1,
      slotIds: [slot['CSEN 951 L1'], slot['CSEN 953 L1']],
    }, String(user.coord._id));
    lg = await LectureGroup.findById(created.lectureGroupId);
  }
  const tg = {};
  for (const [num, names] of [[1, ['CSEN 951 T1', 'CSEN 951 Lab1', 'CSEN 953 T1']], [2, ['CSEN 951 T2', 'CSEN 951 Lab2', 'CSEN 953 T2']]]) {
    let g = await TutorialGroup.findOne({ lectureGroupId: lg._id, tutorialNum: num });
    if (!g) {
      const created = await createTutorialGroup({ lectureGroupId: String(lg._id), tutorialNum: num, slotIds: names.map((n) => slot[n]) }, String(user.coord._id));
      g = await TutorialGroup.findById(created.tutorialGroupId);
    }
    if (g.status !== 'Published') await updateTutorialGroup(String(g._id), { status: 'Published' }, String(user.coord._id));
    tg[num] = g;
  }
  for (const [key, num] of [['n1', 1], ['n2', 2]]) {
    if (await Schedule.exists({ student: user[key]._id, termId: term._id })) continue;
    await assignStudents({ termId: String(term._id), tutorialGroupId: String(tg[num]._id), studentIds: [String(user[key]._id)] }, String(user.coord._id));
    log(`assigned  ${user[key].gucEmail} -> L1/T${num}`);
  }

  // 5. an advising student whose schedule is already Ready for Student Review (frozen-schedule tests)
  if (!await Schedule.exists({ student: user.rdy._id, termId: term._id })) {
    await Schedule.create({
      student: user.rdy._id, termId: term._id, studentType: 'advising', status: 'Ready for Student Review',
      createdBy: user.coord._id, updatedBy: user.coord._id,
    });
    log(`ready     ${user.rdy.gucEmail}: Ready for Student Review`);
  }

  // ---------- summary for the Postman environment ----------
  log('\n=== Postman environment: set these values ===');
  log(`termSeason            ${TERM.season}`);
  log(`termYear              ${TERM.academicYear}`);
  log(`mandatoryOfferingId   ${offering['CSEN 938']._id}   (CSEN 938: mandatory for A, P, L)`);
  log(`notEligibleOfferingId ${offering['DMET 931']._id}   (DMET 931: not in the CSEN curriculum)`);
  log(`unpublishedOfferingId ${offering['CSEN 937']._id}   (CSEN 937: draft offering)`);
  log(`otherTermOfferingId   ${otherOffering._id}   (CSEN 931 in ${otherTerm.name})`);
  log('(extraGroupId stays empty: the swap data has exactly two groups)');
  log(`\nAll accounts use the password ${PASSWORD}`);
}

try {
  await main();
} catch (err) {
  console.error('Failed:', err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}