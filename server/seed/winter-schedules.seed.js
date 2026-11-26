// Full timetables for the running term, Winter 2026/2027, so every student's schedule and course list
// looks like a real GUC semester:
//   1. a published offering for every course each study group (major + semester with students) takes:
//      its curriculum courses, the language courses of semesters 1-4 and two electives in semesters 7 and 9
//   2. for each study group: one lecture group and three tutorial groups (tutorials and labs), at GUC
//      periods, with one day off, rooms and instructors that never clash across the whole term
//   3. the standard templates (lecture group L1 + tutorial groups T1-T3, published) through the
//      same code as the Coordinator's screens, which checks them (reqs 28-29)
//   4. every normal student assigned to a tutorial group through req 30's code (Processed schedule,
//      seats taken), and every advising student given a Processed schedule from their group's slots
//
// Builds Winter 2026/2027 once: when the term already has offerings it does nothing, so running the
// shared seed again changes nothing. With --rebuild it starts over: that term's offerings, slots,
// templates, schedules, slot-change and swap requests are deleted first. Other terms are left alone, and so is any student
// who has a schedule in another term (the team34 accounts Team 4's Spring checklist uses).
// Run from server/ after the evaluation seeds:  node seed/winter-schedules.seed.js
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import Course from '../src/modules/courses/courses.model.js';
import CourseOffering from '../src/modules/courseOfferings/courseOfferings.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';
import Instructor from '../src/modules/courseOfferings/instructors.model.js';
import OfferingInstructor from '../src/modules/courseOfferings/offeringInstructors.model.js';
import { GUC_SLOTS } from '../src/modules/courseOfferings/courseOfferings.rules.js';
import {
  LectureGroup, LectureGroupSlot, TutorialGroup, TutorialGroupSlot, Schedule, ScheduleSlot,
} from '../src/modules/schedules/schedules.model.js';
import {
  createLectureGroup, createTutorialGroup, updateTutorialGroup, assignStudents,
} from '../src/modules/schedules/schedules.service.js';
import { SlotChangeRequest } from '../src/modules/slot-changes/slot-changes.model.js';
import { SwapRequest } from '../src/modules/swaps/swaps.model.js';

const TERM = { season: 'Winter', academicYear: '2026/2027' };
// Advising students whose Winter schedule is built through the advising services instead, in each
// status the checklist needs (evaluation-scenario.seed.js): they get no Processed schedule here
const ADVISED_IN_THE_APP = ['58-3110', '58-3130', '58-1001', '61-2258', '61-0874', '58-1002', '58-1003', '55-3307', '52-1190'];
const MAJORS = ['CSEN', 'DMET'];
const DAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'];
const TUTORIAL_GROUPS = 3;
const CAPACITY = { Lecture: 150, Tutorial: 28, Lab: 25 };

// Language courses have no recommended semester in the curriculum (same plan as evaluation.seed.js)
const LANGUAGE_COURSES = { 1: ['AS 102', 'DE 101'], 2: ['SM 101', 'DE 202'], 3: ['DE 303', 'RPW 401'], 4: ['DE 404', 'CPS 402'] };
// Winter electives, so the senior semesters have a full week too
const ELECTIVES = {
  'CSEN-7': ['CSEN 905'],
  'CSEN-9': ['CSEN 905', 'CSEN 907'],
  'DMET-7': ['DMET 905'],
  'DMET-9': ['DMET 905', 'DMET 907'],
};

// More staff, so every lecture and most sections have an instructor without double-booking anyone
const EXTRA_INSTRUCTORS = [
  ['Dr. Sherif Kamel', 'sherif.kamel'], ['Dr. Dalia Mansour', 'dalia.mansour'], ['Dr. Karim Zaki', 'karim.zaki'],
  ['Dr. Layla Hamed', 'layla.hamed'], ['Dr. Omar Shaker', 'omar.shaker'], ['Dr. Noha Fikry', 'noha.fikry'],
  ['Eng. Hazem Talaat', 'hazem.talaat'], ['Eng. Reem Osama', 'reem.osama'], ['Eng. Khaled Wahba', 'khaled.wahba'],
  ['Eng. Salma Ragheb', 'salma.ragheb'], ['Eng. Adham Fouad', 'adham.fouad'], ['Eng. Mai Abdelaziz', 'mai.abdelaziz'],
  ['Eng. Youssef Badr', 'youssef.badr'], ['Eng. Hend Mahmoud', 'hend.mahmoud'], ['Eng. Tarek Sobhy', 'tarek.sobhy'],
  ['Eng. Rana Galal', 'rana.galal'], ['Eng. Bassel Nour', 'bassel.nour'], ['Eng. Jailan Fahmy', 'jailan.fahmy'],
];

// Rooms by slot type
const ROOMS = {
  Lecture: Array.from({ length: 20 }, (_, i) => `H${i + 1}`),
  Tutorial: ['C3', 'C4', 'C5', 'C6', 'C7'].flatMap((b) => Array.from({ length: 14 }, (_, i) => `${b}.${101 + i}`)),
  Lab: ['D4', 'C7'].flatMap((b) => Array.from({ length: 12 }, (_, i) => `${b}.${b === 'D4' ? 201 + i : 301 + i}`)),
};

// Weekly meetings from the course's hours: one 90-minute GUC period per 2 hours
const meetings = (hours) => (hours > 0 ? Math.ceil(hours / 2) : 0);
const cellKey = ({ day, period }) => `${day}|${period}`;

// --- Term-wide bookings: a room or an instructor is used once per period ----------------------------

const roomsTaken = new Map(); // cell -> Set(room)
const staffTaken = new Map(); // cell -> Set(instructorId)
const taken = (map, cell) => map.get(cellKey(cell)) ?? map.set(cellKey(cell), new Set()).get(cellKey(cell));

function freeRoom(type, cell, offset) {
  const pool = ROOMS[type];
  for (let i = 0; i < pool.length; i++) {
    const room = pool[(offset + i) % pool.length];
    if (!taken(roomsTaken, cell).has(room)) return room;
  }
  return null;
}

// The first instructor of the pool free in every cell, or null; rotating the start spreads the load
function freeInstructor(pool, cells, offset) {
  for (let i = 0; i < pool.length; i++) {
    const instructor = pool[(offset + i) % pool.length];
    if (cells.every((cell) => !taken(staffTaken, cell).has(String(instructor._id)))) return instructor;
  }
  return null;
}

// --- Seed ------------------------------------------------------------------------------------------

const need = async (promise, what) => {
  const value = await promise;
  if (!value) throw new Error(`${what} not found: run npm run seed:evaluation first`);
  return value;
};

async function clearTerm(termId) {
  const offeringIds = await CourseOffering.distinct('_id', { term: termId });
  const scheduleIds = await Schedule.distinct('_id', { termId });
  const lectureGroupIds = await LectureGroup.distinct('_id', { termId });
  const tutorialGroupIds = await TutorialGroup.distinct('_id', { lectureGroupId: { $in: lectureGroupIds } });
  const counts = {
    slotChanges: (await SlotChangeRequest.deleteMany({ termId })).deletedCount,
    swaps: (await SwapRequest.deleteMany({ termId })).deletedCount,
    scheduleSlots: (await ScheduleSlot.deleteMany({ scheduleId: { $in: scheduleIds } })).deletedCount,
    schedules: (await Schedule.deleteMany({ _id: { $in: scheduleIds } })).deletedCount,
    tutorialGroups: (await TutorialGroup.deleteMany({ _id: { $in: tutorialGroupIds } })).deletedCount,
    lectureGroups: (await LectureGroup.deleteMany({ _id: { $in: lectureGroupIds } })).deletedCount,
    slots: (await Slot.deleteMany({ term: termId })).deletedCount,
    offerings: (await CourseOffering.deleteMany({ _id: { $in: offeringIds } })).deletedCount,
  };
  await TutorialGroupSlot.deleteMany({ tutorialGroupId: { $in: tutorialGroupIds } });
  await LectureGroupSlot.deleteMany({ lectureGroupId: { $in: lectureGroupIds } });
  await OfferingInstructor.deleteMany({ offering: { $in: offeringIds } });
  console.log('cleared   ', Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', '));
}

async function loadInstructors() {
  for (const [name, user] of EXTRA_INSTRUCTORS) {
    const email = `${user}@guc.edu.eg`;
    if (!await Instructor.exists({ email })) await Instructor.create({ name, email });
  }
  const all = await Instructor.find().sort({ name: 1 }).lean();
  return {
    lecturers: all.filter((i) => /^(Dr\.|Test Lecturer)/.test(i.name)),
    assistants: all.filter((i) => /^(Eng\.|Test TA)/.test(i.name)),
  };
}

// The courses one study group takes this term
function coursesOf({ major, semester }, courses) {
  const curriculum = courses
    .filter((c) => c.courseType !== 'elective' && c.recommendedFor.some((r) => r.major === major && r.semester === semester))
    .map((c) => c.code);
  // The bachelor project has its own offering (bachelor.seed.js): it is not part of a study group's week
  return [...new Set([...curriculum, ...(LANGUAGE_COURSES[semester] ?? []), ...(ELECTIVES[`${major}-${semester}`] ?? [])])]
    .filter((code) => code !== 'BACH 800')
    .sort();
}

async function seed() {
  await connectDB();
  const term = await need(AcademicTerm.findOne(TERM), 'Winter 2026/2027 term');
  const admin = await need(User.findOne({ role: 'administrator' }), 'An administrator');
  const coordinator = await need(User.findOne({ role: 'coordinator' }), 'A coordinator');
  const termId = String(term._id);

  if (!process.argv.includes('--rebuild') && await CourseOffering.exists({ term: term._id })) {
    console.log('skipped    Winter 2026/2027 is already built (run with --rebuild to start it over)');
    return;
  }
  await clearTerm(term._id);
  const { lecturers, assistants } = await loadInstructors();

  // Students: everyone of CSEN or DMET, except those with a schedule in another term
  const elsewhere = new Set((await Schedule.distinct('student', { termId: { $ne: term._id } })).map(String));
  const students = (await User.find({
    role: 'student', isActive: { $ne: false }, major: { $in: MAJORS }, currentSemester: { $gte: 1, $lte: 10 },
  }).sort({ studentId: 1 }).lean()).filter((s) => !elsewhere.has(String(s._id)));

  // 1. Offerings: one per course, open to every study group that takes it (a group with no Winter
  //    course, e.g. semester 8 whose only course is the bachelor project, has no week here)
  const courses = await Course.find({ deletedAt: null }).lean();
  const courseByCode = new Map(courses.map((c) => [c.code, c]));
  const groups = [...new Map(students.map((s) => [`${s.major}-${s.currentSemester}`, { major: s.major, semester: s.currentSemester }])).values()]
    .map((group) => ({ ...group, codes: coursesOf(group, courses) }))
    .filter((group) => group.codes.length)
    .sort((a, b) => a.major.localeCompare(b.major) || a.semester - b.semester);
  const groupsByCode = new Map();
  for (const group of groups) {
    for (const code of group.codes) {
      if (!courseByCode.has(code)) throw new Error(`Course ${code} is missing: run seed/curriculum.seed.js first`);
      groupsByCode.set(code, [...(groupsByCode.get(code) ?? []), group]);
    }
  }
  const offerings = new Map(); // code -> { offering, course, counters }
  for (const [code, eligible] of groupsByCode) {
    const eligibleGroups = eligible.map(({ major, semester }) => ({ major, semester }));
    const offering = await CourseOffering.create({
      course: courseByCode.get(code)._id, term: term._id, eligibleGroups,
      groupKeys: eligibleGroups.map((g) => `${g.major}-${g.semester}`),
      status: 'published', publishedAt: new Date(), publishedBy: admin._id, createdBy: admin._id,
    });
    offerings.set(code, { offering, course: courseByCode.get(code), counters: { Lecture: 0, Tutorial: 0, Lab: 0 }, staff: new Set() });
  }
  console.log(`offerings  ${offerings.size} published for ${groups.length} study groups`);

  // Creates one group's slots (one per meeting) and books its rooms and instructor
  let roomOffset = 0;
  async function createGroupSlots(entry, type, cells, { major, lectureGroup }) {
    const groupNumber = ++entry.counters[type];
    const pool = type === 'Lecture' ? lecturers : assistants;
    const instructor = freeInstructor(pool, cells, groupNumber + roomOffset);
    const docs = [];
    for (const cell of cells) {
      const room = freeRoom(type, cell, roomOffset++);
      if (!room) throw new Error(`No free ${type} room on ${cell.day} period ${cell.period + 1}`);
      taken(roomsTaken, cell).add(room);
      if (instructor) taken(staffTaken, cell).add(String(instructor._id));
      const { startTime, endTime } = GUC_SLOTS[cell.period];
      docs.push({
        offering: entry.offering._id, term: term._id, course: entry.course._id, type, groupNumber,
        lectureGroup: type === 'Lecture' ? undefined : lectureGroup,
        major: type === 'Lecture' ? undefined : major,
        day: cell.day, startTime, endTime, room, instructor: instructor?._id, maxCapacity: CAPACITY[type],
      });
    }
    if (instructor) entry.staff.add(String(instructor._id));
    return (await Slot.insertMany(docs)).map((s) => String(s._id));
  }

  // Picks `count` cells on different days from `order`, skipping `busy` (a Set of cell keys)
  function pickCells(order, busy, count, what) {
    const chosen = [];
    for (const cell of order) {
      if (chosen.length === count) break;
      if (busy.has(cellKey(cell)) || chosen.some((c) => c.day === cell.day)) continue;
      chosen.push(cell);
    }
    if (chosen.length < count) throw new Error(`No room in the week for ${what}`);
    chosen.forEach((cell) => busy.add(cellKey(cell)));
    return chosen;
  }

  // 2. Each study group's week: lectures in the mornings, then each tutorial group's sections
  const coordinatorId = String(coordinator._id);
  for (const [gi, group] of groups.entries()) {
    const dayOff = DAYS[(gi * 5 + 3) % DAYS.length];
    const days = DAYS.filter((d) => d !== dayOff);
    const rotated = days.map((_, i) => days[(i + gi) % days.length]);
    const order = GUC_SLOTS.flatMap((_, period) => rotated.map((day) => ({ day, period })));
    group.dayOff = dayOff;

    const lectureBusy = new Set();
    const lectureSlotIds = [];
    const lectureNumber = {};
    for (const code of group.codes) {
      const entry = offerings.get(code);
      const count = meetings(entry.course.lectureHours);
      if (!count) continue;
      const cells = pickCells(order, lectureBusy, count, `${group.major} ${group.semester} ${code} lectures`);
      lectureSlotIds.push(...await createGroupSlots(entry, 'Lecture', cells, group));
      lectureNumber[code] = entry.counters.Lecture;
    }

    const tutorialSlotIds = [];
    for (let t = 0; t < TUTORIAL_GROUPS; t++) {
      const busy = new Set(lectureBusy);
      // Each tutorial group starts from a different point of the week, so their sections differ
      const free = order.filter((cell) => !lectureBusy.has(cellKey(cell)));
      const start = (t * 4 + gi) % free.length;
      const sectionOrder = [...free.slice(start), ...free.slice(0, start)];
      const ids = [];
      for (const code of group.codes) {
        const entry = offerings.get(code);
        for (const [type, hours] of [['Tutorial', entry.course.tutorialHours], ['Lab', entry.course.labHours]]) {
          const count = meetings(hours);
          if (!count) continue;
          const cells = pickCells(sectionOrder, busy, count, `${group.major} ${group.semester} T${t + 1} ${code} ${type}`);
          ids.push(...await createGroupSlots(entry, type, cells, { major: group.major, lectureGroup: lectureNumber[code] }));
        }
      }
      tutorialSlotIds.push(ids);
    }

    // 3. The template, through the Coordinator's code (it checks completeness and clashes)
    const lecture = await createLectureGroup({
      termId, major: group.major, semester: group.semester, lectureGroupNum: 1, slotIds: lectureSlotIds,
    }, coordinatorId);
    group.tutorialGroups = [];
    for (let t = 0; t < TUTORIAL_GROUPS; t++) {
      const created = await createTutorialGroup({
        lectureGroupId: String(lecture.lectureGroupId), tutorialNum: t + 1, slotIds: tutorialSlotIds[t],
      }, coordinatorId);
      await updateTutorialGroup(String(created.tutorialGroupId), { status: 'Published' }, coordinatorId);
      group.tutorialGroups.push({ id: String(created.tutorialGroupId), slotIds: [...lectureSlotIds, ...tutorialSlotIds[t]] });
    }
    const perWeek = lectureSlotIds.length + tutorialSlotIds[0].length;
    console.log(`template   ${group.major} sem ${group.semester}: ${group.codes.length} courses, ${perWeek} classes a week, ` +
      `L1/T1-T${TUTORIAL_GROUPS} published, day off ${dayOff}`);
  }

  // Every offering lists the instructors its slots use
  const links = [...offerings.values()].flatMap(({ offering, staff }) => [...staff].map((instructor) => ({ offering: offering._id, instructor })));
  await OfferingInstructor.insertMany(links);

  // 4. Students. Normal: through req 30's assignment (one group at a time). Advising: their own
  //    Processed schedule built from the group's slots, with the seats counted.
  const now = new Date();
  for (const group of groups) {
    const members = students.filter((s) => s.major === group.major && s.currentSemester === group.semester);
    const byGroup = Array.from({ length: TUTORIAL_GROUPS }, () => []);
    members.filter((s) => s.studentType === 'normal').forEach((s, i) => byGroup[i % TUTORIAL_GROUPS].push(s));
    for (const [t, list] of byGroup.entries()) {
      if (!list.length) continue;
      await assignStudents({ termId, tutorialGroupId: group.tutorialGroups[t].id, studentIds: list.map((s) => String(s._id)) }, coordinatorId);
      for (const s of list) console.log(`assigned   ${s.studentId}  ${s.fullName.padEnd(22)} ${group.major} sem ${group.semester} L1/T${t + 1}`);
    }

    for (const [i, s] of members.filter((m) => m.studentType === 'advising').entries()) {
      if (ADVISED_IN_THE_APP.includes(s.studentId)) continue;
      const { slotIds } = group.tutorialGroups[(i + 1) % TUTORIAL_GROUPS];
      const schedule = await Schedule.create({
        student: s._id, termId: term._id, studentType: 'advising', status: 'Processed', version: 1,
        processedAt: now, createdBy: coordinator._id, updatedBy: coordinator._id,
      });
      await ScheduleSlot.insertMany(slotIds.map((slotId) => ({ scheduleId: schedule._id, slotId })));
      await Slot.updateMany({ _id: { $in: slotIds } }, { $inc: { assignedCount: 1 } });
      console.log(`advising   ${s.studentId}  ${s.fullName.padEnd(22)} ${group.major} sem ${group.semester}  ${slotIds.length} classes, Processed`);
    }
  }
  if (elsewhere.size) console.log(`skipped    ${elsewhere.size} students who already have a schedule in another term`);

  // 5. David Hanna's swap history (reqs 35-39), from before the swap deadline. It matches where
  //    everyone is now: David moved from T1 to T2 when Yassin Ehab (then in T2) took his place in T1.
  const david = students.find((s) => s.gucEmail === 'david.hanna@student.guc.edu.eg');
  const yassin = students.find((s) => s.gucEmail === 'yassin.ehab@student.guc.edu.eg');
  const davidGroup = groups.find((g) => david && g.major === david.major && g.semester === david.currentSemester);
  if (david && yassin && davidGroup) {
    const [t1, t2, t3] = davidGroup.tutorialGroups.map((g) => new mongoose.Types.ObjectId(g.id));
    const at = (date) => new Date(`${date}+02:00`);
    const request = (fields, created, updated) => ({
      student: david._id, termId: term._id, createdAt: at(created), updatedAt: at(updated), ...fields,
    });
    await SwapRequest.collection.insertMany([
      request({ currentGroupId: t1, desiredGroupIds: [t2, t3], status: 'Completed', completedBy: yassin._id, completedAt: at('2026-09-18T14:20:00') },
        '2026-09-16T10:05:00', '2026-09-18T14:20:00'),
      request({ currentGroupId: t2, desiredGroupIds: [t3], status: 'Withdrawn', withdrawnAt: at('2026-09-21T09:40:00') },
        '2026-09-20T19:30:00', '2026-09-21T09:40:00'),
      request({ currentGroupId: t2, desiredGroupIds: [t3], status: 'Expired', expiredAt: at('2026-09-26T00:00:00') },
        '2026-09-23T12:15:00', '2026-09-26T00:00:00'),
    ]);
    console.log('swaps      David Hanna: one completed (T1 -> T2 with Yassin Ehab), one withdrawn, one expired');
  }
}

try {
  await seed();
} catch (err) {
  console.error('Failed:', err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
