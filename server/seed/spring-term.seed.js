// The upcoming term, Spring 2026/2027, as a real term. Its advising deadline is still ahead, so every
// advising action (drafts, slot changes, preferences) and the swaps happen in it.
//   1. a published offering for every course each study group takes in Spring: a Winter cohort
//      (odd semester) moves up one semester; the language courses and two senior electives too
//   2. for each study group: one lecture group and three tutorial groups, at GUC periods, with one
//      day off, rooms and instructors that never clash across the whole term
//   3. the standard templates (L1 + T1-T3) through the Coordinator's code (reqs 28-29); DMET 3's T3
//      is left a Draft so it can be published in the app (req 29)
//   4. CSEN 908 and DMET 908 offered as unpublished drafts (req 27 publishes them)
//   5. Hassan Ali's study group (CSEN 3) assigned through req 30's code: Hassan Ali and Mazen Adel
//      in T1, Omar Nabil in T2, Salma Fathy in T3. Laila Hosny is left for req 30 in the app.
// Advising students get no Spring schedule here: evaluation-scenario.seed.js builds their drafts
// through the advising services, in every status. David Hanna and Lilian Eskaros are left alone.
//
// Builds the term once: when it already has offerings (other than the bachelor project's) it does
// nothing, so the shared seed can run again. Run from server/ after winter-schedules.seed.js and
// bachelor.seed.js:  node seed/spring-term.seed.js
import dotenv from 'dotenv';
dotenv.config();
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

const TERM = { season: 'Spring', academicYear: '2026/2027' };
const MAJORS = ['CSEN', 'DMET'];
const DAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'];
const TUTORIAL_GROUPS = 3;
const CAPACITY = { Lecture: 150, Tutorial: 28, Lab: 25 };

// Language courses have no recommended semester in the curriculum (same plan as evaluation.seed.js)
const LANGUAGE_COURSES = { 1: ['AS 102', 'DE 101'], 2: ['SM 101', 'DE 202'], 3: ['DE 303', 'RPW 401'], 4: ['DE 404', 'CPS 402'] };
// Spring electives, so the senior semesters have a full week too (keyed by the Spring semester)
const ELECTIVES = {
  'CSEN-8': ['CSEN 906'],
  'DMET-8': ['DMET 906'],
};
// Offered as unpublished drafts only (req 27: the Administrator publishes them)
const DRAFT_OFFERINGS = ['CSEN 908', 'DMET 908'];
// The bachelor project has its own offering (bachelor.seed.js)
const OWN_OFFERING = ['BACH 800'];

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

// The Spring semester of a study group: a Winter cohort (odd semester) moves up one; an even one
// (students advised off the standard plan) takes its own semester's Spring courses
const springSemester = (semester) => (semester % 2 === 1 ? semester + 1 : semester);

// The courses one study group (named by the students' current semester) takes this Spring
function coursesOf({ major, semester }, courses) {
  const spring = springSemester(semester);
  const curriculum = courses
    .filter((c) => c.courseType !== 'elective' && c.recommendedFor.some((r) => r.major === major && r.semester === spring))
    .map((c) => c.code);
  return [...new Set([...curriculum, ...(LANGUAGE_COURSES[spring] ?? []), ...(ELECTIVES[`${major}-${spring}`] ?? [])])]
    .filter((code) => !OWN_OFFERING.includes(code))
    .sort();
}

async function seed() {
  await connectDB();
  const term = await need(AcademicTerm.findOne(TERM), 'Spring 2026/2027 term');
  const admin = await need(User.findOne({ role: 'administrator' }), 'An administrator');
  const coordinator = await need(User.findOne({ role: 'coordinator' }), 'A coordinator');
  const termId = String(term._id);

  const courses = await Course.find({ deletedAt: null }).lean();
  const courseByCode = new Map(courses.map((c) => [c.code, c]));
  const ownIds = OWN_OFFERING.map((code) => courseByCode.get(code)?._id).filter(Boolean);
  if (await CourseOffering.exists({ term: term._id, course: { $nin: ownIds } })) {
    console.log('skipped    Spring 2026/2027 already has its offerings');
    return;
  }
  const { lecturers, assistants } = await loadInstructors();

  // Study groups: every major + semester with an active student (normal or advising)
  const students = await User.find({
    role: 'student', isActive: { $ne: false }, major: { $in: MAJORS }, currentSemester: { $gte: 1, $lte: 10 },
  }).sort({ studentId: 1 }).lean();
  const groups = [...new Map(students.map((s) => [`${s.major}-${s.currentSemester}`, { major: s.major, semester: s.currentSemester }])).values()]
    .map((group) => ({ ...group, codes: coursesOf(group, courses) }))
    .filter((group) => group.codes.length)
    .sort((a, b) => a.major.localeCompare(b.major) || a.semester - b.semester);

  // 1. Offerings: one per course, open to every study group that takes it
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
      // DMET 3's last tutorial group stays a Draft: req 29 publishes it in the app
      const keepDraft = group.major === 'DMET' && group.semester === 3 && t === TUTORIAL_GROUPS - 1;
      if (!keepDraft) await updateTutorialGroup(String(created.tutorialGroupId), { status: 'Published' }, coordinatorId);
      group.tutorialGroups.push({ id: String(created.tutorialGroupId), slotIds: [...lectureSlotIds, ...tutorialSlotIds[t]] });
    }
    const perWeek = lectureSlotIds.length + tutorialSlotIds[0].length;
    console.log(`template   ${group.major} sem ${group.semester}: ${group.codes.length} courses, ${perWeek} classes a week, ` +
      `L1/T1-T${TUTORIAL_GROUPS}${group.major === 'DMET' && group.semester === 3 ? ` (T${TUTORIAL_GROUPS} draft)` : ' published'}, day off ${dayOff}`);
  }

  // Every offering lists the instructors its slots use
  const links = [...offerings.values()].flatMap(({ offering, staff }) => [...staff].map((instructor) => ({ offering: offering._id, instructor })));
  await OfferingInstructor.insertMany(links);

  // 4. Draft offerings for req 27, each with a lecture and a tutorial
  const allCells = GUC_SLOTS.flatMap((_, period) => DAYS.map((day) => ({ day, period })));
  for (const code of DRAFT_OFFERINGS) {
    const course = courseByCode.get(code);
    if (!course) continue;
    const eligibleGroups = [{ major: 'CSEN', semester: 9 }, { major: 'DMET', semester: 9 }];
    const offering = await CourseOffering.create({
      course: course._id, term: term._id, eligibleGroups, groupKeys: eligibleGroups.map((g) => `${g.major}-${g.semester}`),
      status: 'draft', createdBy: admin._id,
    });
    const entry = { offering, course, counters: { Lecture: 0, Tutorial: 0, Lab: 0 }, staff: new Set() };
    // Thursday afternoon: the 4th and 5th periods (rooms are free; nobody takes these yet)
    const [lecture, tutorial] = allCells.filter((cell) => cell.day === 'Thu' && cell.period >= 3);
    await createGroupSlots(entry, 'Lecture', [lecture], { major: 'CSEN' });
    await createGroupSlots(entry, 'Tutorial', [tutorial], { major: 'CSEN', lectureGroup: 1 });
    console.log(`draft      ${code}: offering not published yet (Lecture 1, Tutorial 1)`);
  }

  // 5. Hassan Ali's study group (CSEN 3): the normal students the Spring swaps use
  const cohort = groups.find((g) => g.major === 'CSEN' && g.semester === 3);
  const placement = [['58-2215', 0], ['58-4103', 0], ['58-4101', 1], ['58-4102', 2]];
  for (const [studentId, t] of placement) {
    const student = students.find((s) => s.studentId === studentId);
    if (!cohort || !student) continue;
    await assignStudents({ termId, tutorialGroupId: cohort.tutorialGroups[t].id, studentIds: [String(student._id)] }, String(coordinator._id));
    console.log(`assigned   ${student.studentId}  ${student.fullName.padEnd(16)} CSEN sem 3 L1/T${t + 1}`);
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
