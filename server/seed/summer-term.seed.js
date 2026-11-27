// The two summer rounds of 2026/2027 with an offering for every core course, so summer terms can be
// shown and used: offerings listed per term (req 23), copied into a later summer (req 24), and
// graduation plans that place a course in a summer term (reqs 103-107).
//   Summer Round 1 2026/2027: 3 to 31 July 2027      Summer Round 2 2026/2027: 7 August to 4 September 2027
// Every core course except the bachelor project (the catalogue lists them as offered in Summer too,
// seed/curriculum.csv) is offered once, published, for the majors it is given to (CSEN, DMET or both):
//   Round 1 offers the Winter courses, Round 2 the Spring courses (a course already offered in either
//   round stays where it is). Each course has Lecture 1 for everyone, then Tutorial 1 / Lab 1 for CSEN
//   and Tutorial 2 / Lab 2 for DMET at the same times (in different rooms).
//   Courses of the same semester never meet at the same time, like a study group's week; courses of
//   different semesters may share a period, always in different rooms. Instructors take turns.
// Only adds what is missing (a round's missing courses, at periods still free for their semester),
// so running it again changes nothing. Run from server/ after the curriculum and the instructors:
//   node seed/summer-term.seed.js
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
import { createTerm } from '../src/modules/academicTerms/academicTerms.service.js';

// Dates follow Team 3's term rules: a summer round starts in its month (July / August of the
// academic year's second year) and lasts 3 to 5 weeks. season: the courses each round offers.
const ROUNDS = [
  {
    season: 'Winter',
    term: {
      academicYear: '2026/2027', season: 'Summer Round 1',
      startDate: '2027-07-03', endDate: '2027-07-31', teachingStartDate: '2027-07-04', teachingEndDate: '2027-07-29',
      registrationStartDate: '2027-06-20', registrationEndDate: '2027-07-02',
      advisingDeadline: '2027-07-01T21:59:59Z', swapDeadline: '2027-07-08T21:59:59Z',
    },
  },
  {
    season: 'Spring',
    term: {
      academicYear: '2026/2027', season: 'Summer Round 2',
      startDate: '2027-08-07', endDate: '2027-09-04', teachingStartDate: '2027-08-08', teachingEndDate: '2027-09-02',
      registrationStartDate: '2027-07-25', registrationEndDate: '2027-08-06',
      advisingDeadline: '2027-08-05T21:59:59Z', swapDeadline: '2027-08-12T21:59:59Z',
    },
  },
];
const NOT_IN_SUMMER = ['BACH 800']; // the bachelor project runs in Winter or Spring only

const DAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'];
// The sections of each major: CSEN takes group 1, DMET group 2 (same time, other room)
const MAJORS = [{ major: 'CSEN', groupNumber: 1 }, { major: 'DMET', groupNumber: 2 }];
const CAPACITY = { Lecture: 120, Tutorial: 25, Lab: 20 };
const ROOMS = {
  Lecture: Array.from({ length: 20 }, (_, i) => `H${i + 1}`),
  Tutorial: ['C3', 'C4', 'C5', 'C6'].flatMap((b) => Array.from({ length: 12 }, (_, i) => `${b}.${201 + i}`)),
  Lab: ['D4', 'D5'].flatMap((b) => Array.from({ length: 12 }, (_, i) => `${b}.${101 + i}`)),
};

// One weekly meeting (a 90-minute GUC period) per 2 hours
const meetings = (hours) => (hours > 0 ? Math.ceil(hours / 2) : 0);
const cellKey = (day, startTime) => `${day}|${startTime}`;
// The semester a course is recommended in (its first one), the key of its "study group" week
const semesterOf = (course) => Math.min(...course.recommendedFor.map((g) => g.semester).filter(Boolean), 99);

async function buildRound({ season, term: termData }, { admin, lecturers, assistants, courses, inSummer }) {
  const name = `${termData.season} ${termData.academicYear}`;
  let term = await AcademicTerm.findOne({ academicYear: termData.academicYear, season: termData.season });
  if (!term) term = await createTerm(termData); // Team 3's rules check the dates

  // This round's courses that no summer round offers yet, by semester
  const toAdd = courses
    .filter((c) => c.offeringSeasons.includes(season) && !inSummer.has(String(c._id)))
    .sort((a, b) => semesterOf(a) - semesterOf(b) || a.code.localeCompare(b.code));
  if (!toAdd.length) return `${name}: every course already offered`;

  // What the round already uses: the periods of each semester, and the rooms of each period
  const existing = await Slot.find({ term: term._id }).populate('course', 'recommendedFor').lean();
  const periodsOf = new Map(); // semester -> Set(cell)
  const roomsAt = new Map(); // cell -> Set(room)
  const busy = (map, key) => map.get(key) ?? map.set(key, new Set()).get(key);
  for (const s of existing) {
    busy(periodsOf, semesterOf(s.course ?? { recommendedFor: [] })).add(cellKey(s.day, s.startTime));
    busy(roomsAt, cellKey(s.day, s.startTime)).add(s.room);
  }
  const cells = GUC_SLOTS.flatMap((slot, period) => DAYS.map((day) => ({ day, period, key: cellKey(day, slot.startTime) })));
  // The next period free for this semester (rotating the start per semester spreads the rooms' load)
  const takeCell = (semester) => {
    const taken = busy(periodsOf, semester);
    const start = (semester * 7) % cells.length;
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[(start + i) % cells.length];
      if (!taken.has(cell.key)) {
        taken.add(cell.key);
        return cell;
      }
    }
    throw new Error(`${name}: semester ${semester} has no free period left`);
  };
  const takeRoom = (type, cell) => {
    const used = busy(roomsAt, cell.key);
    const room = ROOMS[type].find((r) => !used.has(r));
    if (!room) throw new Error(`${name}: no free ${type} room on ${cell.day} ${GUC_SLOTS[cell.period].startTime}`);
    used.add(room);
    return room;
  };
  let lecturerTurn = existing.length;
  let assistantTurn = existing.length;

  const added = [];
  for (const course of toAdd) {
    const semester = semesterOf(course);
    const eligibleGroups = course.recommendedFor.filter((g) => g.semester).map(({ major, semester: s }) => ({ major, semester: s }));
    const offering = await CourseOffering.create({
      course: course._id, term: term._id, eligibleGroups,
      groupKeys: eligibleGroups.map((g) => `${g.major}-${g.semester}`),
      status: 'published', publishedAt: new Date(), publishedBy: admin._id, createdBy: admin._id,
    });
    const lecturer = lecturers[lecturerTurn++ % lecturers.length];
    const staff = new Set(lecturer ? [String(lecturer._id)] : []);
    const docs = [];
    const slot = (type, groupNumber, cell, instructor, extra = {}) => {
      const { startTime, endTime } = GUC_SLOTS[cell.period];
      docs.push({
        offering: offering._id, term: term._id, course: course._id, type, groupNumber, day: cell.day, startTime, endTime,
        room: takeRoom(type, cell), instructor: instructor?._id, maxCapacity: CAPACITY[type], ...extra,
      });
    };

    // Lecture 1, for both majors
    for (let i = 0; i < meetings(course.lectureHours); i++) slot('Lecture', 1, takeCell(semester), lecturer);
    // Tutorials and labs: one time for both majors' sections, a room and an assistant each
    for (const [type, hours] of [['Tutorial', course.tutorialHours], ['Lab', course.labHours]]) {
      const times = Array.from({ length: meetings(hours) }, () => takeCell(semester));
      // only the majors the course is given to (a CSEN-only course has no DMET section)
      for (const { major, groupNumber } of MAJORS.filter((m) => eligibleGroups.some((g) => g.major === m.major))) {
        const assistant = assistants[assistantTurn++ % assistants.length];
        if (assistant) staff.add(String(assistant._id));
        for (const cell of times) slot(type, groupNumber, cell, assistant, { lectureGroup: 1, major });
      }
    }
    await Slot.insertMany(docs);
    await OfferingInstructor.insertMany([...staff].map((instructor) => ({ offering: offering._id, instructor })));
    inSummer.add(String(course._id));
    added.push(course.code);
  }
  return `${name}: ${added.length} published offerings added (${added.join(', ')})`;
}

async function seed() {
  await connectDB();
  const admin = await User.findOne({ role: 'administrator' });
  if (!admin) throw new Error('An administrator not found: run npm run seed:evaluation first');
  const instructors = await Instructor.find().sort({ name: 1 }).lean();
  const courses = await Course.find({
    deletedAt: null, courseType: 'core', code: { $nin: NOT_IN_SUMMER }, offeringSeasons: 'Summer',
  }).lean();
  if (!courses.length) throw new Error('No core course is offered in Summer: run seed/curriculum.seed.js first');

  // The courses some summer round of the year already offers (each course is offered once)
  const summerTerms = await AcademicTerm.find({ academicYear: '2026/2027', season: /^Summer/ }).select('_id').lean();
  const inSummer = new Set((await CourseOffering.distinct('course', { term: { $in: summerTerms.map((t) => t._id) } })).map(String));

  const context = {
    admin, courses, inSummer,
    lecturers: instructors.filter((i) => /^(Dr\.|Test Lecturer)/.test(i.name)),
    assistants: instructors.filter((i) => /^(Eng\.|Test TA)/.test(i.name)),
  };
  for (const round of ROUNDS) {
    try {
      console.log(`done       ${await buildRound(round, context)}`);
    } catch (err) {
      console.log(`PROBLEM    ${err.message}`);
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
