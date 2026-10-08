// Test helper: builds the data Team 5's features read, with Teams 3 and 4's real models
// (catalogue, terms, offerings, slots, schedules, templates). Only call it on Timeplex_test.
import mongoose from 'mongoose';
import Course from '../../src/modules/courses/courses.model.js';
import AcademicTerm from '../../src/modules/academicTerms/academicTerms.model.js';
import CourseOffering from '../../src/modules/courseOfferings/courseOfferings.model.js';
import Slot from '../../src/modules/courseOfferings/slots.model.js';
import {
  Schedule,
  ScheduleSlot,
  LectureGroup,
  TutorialGroup,
} from '../../src/modules/schedules/schedules.model.js';
import AcademicRecord from '../../src/modules/academic-records/academic-records.model.js';
import { assertTestDb } from './testDb.js';
import { createUser, login } from './authFixtures.js';

const DAY = 24 * 60 * 60 * 1000;
const daysFromNow = (days) => new Date(Date.now() + days * DAY);

// Extra-hours requests are Sprint 2. Team 2's workflow status finds this stand-in by model name;
// it is registered at import time, so buildIndexes() creates its collection in Timeplex_test.
export const ExtraHoursRequest =
  mongoose.models.ExtraHoursRequest ||
  mongoose.model(
    'ExtraHoursRequest',
    new mongoose.Schema(
      {
        student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        decision: String,
        settlementOption: String,
        settlementStatus: String,
      },
      { timestamps: true }
    )
  );

const both = (semester) => [{ major: 'CSEN', semester }, { major: 'DMET', semester }];

// [code, name, courseType, recommendedFor]; electives and language courses have no semester
const COURSES = [
  ['MATH 101', 'Mathematics I', 'core', both(1)],
  ['PHYS 101', 'Physics I', 'core', both(1)],
  ['CSEN 102', 'Introduction to Computer Science', 'core', both(1)],
  ['CSEN 201', 'Data Structures', 'core', both(2)],
  ['CSEN 301', 'Elective Topics', 'elective', [{ major: 'CSEN' }]],
  ['DMET 101', 'Media Basics', 'core', [{ major: 'DMET', semester: 1 }]],
  ['DMET 501', 'Introduction to Media Engineering', 'core', both(5)],
  ['NETW 501', 'Computer Networks', 'core', both(5)],
  ['GERM 101', 'German I', 'huma', [{ major: 'CSEN' }, { major: 'DMET' }]],
];

function createCourse(code, name, courseType, recommendedFor, extra = {}) {
  return Course.create({
    code,
    name,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    creditHours: 4,
    courseType,
    faculty: 'MET',
    recommendedFor,
    offeringSeasons: ['Winter', 'Spring'],
    ...extra,
  });
}

// One graded attempt, copied from the catalogue course the way a record stores it
export function entry(course, academicYear, season, grade, attempt = 'Regular') {
  return {
    course: course._id,
    courseCode: course.code,
    courseName: course.name,
    creditHours: course.creditHours,
    academicYear,
    season,
    grade,
    attempt,
  };
}

// Registers the student in a course of the term the way Teams 3 and 4 do: a published offering
// with one lecture slot, and a processed schedule holding that slot
export async function registerInCourse(student, course, term, createdBy) {
  assertTestDb();
  const offering = await CourseOffering.create({
    course: course._id,
    term: term._id,
    eligibleGroups: [{ major: student.major, semester: student.currentSemester }],
    groupKeys: [`${student.major}-${student.currentSemester}`],
    status: 'published',
    createdBy: createdBy._id,
  });
  const slot = await Slot.create({
    offering: offering._id,
    term: term._id,
    course: course._id,
    type: 'Lecture',
    groupNumber: 1,
    day: 'Sun',
    startTime: '08:30',
    endTime: '10:00',
    room: 'H14',
    maxCapacity: 100,
    assignedCount: 1,
  });
  const schedule = await Schedule.create({
    student: student._id,
    termId: term._id,
    studentType: student.studentType,
    status: 'Processed',
    processedAt: new Date(),
    version: 1,
  });
  await ScheduleSlot.create({ scheduleId: schedule._id, slotId: slot._id });
}

// The shared world of every Team 5 API test file:
//   staff: advisor (Hoda Samir), otherAdvisor, coordinator, administrator
//   students: Omar 58-1001 (CSEN sem 5, graded record, no schedule), Nour 58-1002 (DMET sem 4,
//     no record, a draft and a pending extra-hours request), a deactivated advising student
//     58-1003, and Laila 61-1004 (normal)
//   catalogue: COURSES plus a deleted course; terms: the running Winter term (advising open)
//     and an upcoming Spring term whose advising deadline has passed
//   templates: CSEN semester 5 in the running term, tutorial group 3 published, group 4 a draft
export async function buildTeam5World() {
  assertTestDb();
  const users = {};
  users.advisor = await createUser('advisor', {
    fullName: 'Hoda Samir',
    gucEmail: 'hoda.samir@guc.edu.eg',
    inAdvisingSystem: true,
  });
  users.otherAdvisor = await createUser('advisor', { inAdvisingSystem: true });
  users.coordinator = await createUser('coordinator');
  users.administrator = await createUser('administrator');
  users.omar = await createUser('student', {
    fullName: 'Omar Hassan',
    gucEmail: 'omar.hassan@student.guc.edu.eg',
    studentId: '58-1001',
    studentType: 'advising',
    major: 'CSEN',
    currentSemester: 5,
    gpa: 3.9, // stored on purpose: req 53 must show the GPA calculated from the record instead
    academicStanding: 'probation',
    advisingReasons: ['probation'],
    advisorId: users.advisor._id,
  });
  users.nour = await createUser('student', {
    fullName: 'Nour Adel',
    gucEmail: 'nour.adel@student.guc.edu.eg',
    studentId: '58-1002',
    studentType: 'advising',
    major: 'DMET',
    currentSemester: 4,
    academicStanding: 'good_standing',
    advisingReasons: ['failed_courses'],
  });
  // Deactivated: must never appear in the advising list or open, though it matches several filters
  users.deactivated = await createUser('student', {
    fullName: 'Karim Deactivated',
    studentId: '58-1003',
    studentType: 'advising',
    major: 'CSEN',
    academicStanding: 'probation',
    advisingReasons: ['probation'],
    advisorId: users.advisor._id,
    isActive: false,
  });
  users.laila = await createUser('student', {
    fullName: 'Laila Mostafa',
    gucEmail: 'laila.mostafa@student.guc.edu.eg',
    studentId: '61-1004',
    studentType: 'normal',
    major: 'CSEN',
  });

  const courses = {};
  for (const [code, ...rest] of COURSES) courses[code] = await createCourse(code, ...rest);
  // Deleted by Team 3 (req 21): hidden from the catalogue, so never a remaining or mandatory course
  courses['CSEN 199'] = await createCourse('CSEN 199', 'Deleted Course', 'core', both(1), {
    deletedAt: new Date(),
  });

  // Created through the model: the dates are around today, so Team 3's year checks do not apply
  const term = await AcademicTerm.create({
    academicYear: '2026/2027',
    season: 'Winter',
    startDate: daysFromNow(-30),
    endDate: daysFromNow(60),
    teachingStartDate: daysFromNow(-25),
    teachingEndDate: daysFromNow(50),
    registrationStartDate: daysFromNow(-45),
    registrationEndDate: daysFromNow(-31),
    advisingDeadline: daysFromNow(10),
    swapDeadline: daysFromNow(10),
  });
  const closedTerm = await AcademicTerm.create({
    academicYear: '2026/2027',
    season: 'Spring',
    startDate: daysFromNow(70),
    endDate: daysFromNow(150),
    teachingStartDate: daysFromNow(75),
    teachingEndDate: daysFromNow(140),
    registrationStartDate: daysFromNow(62),
    registrationEndDate: daysFromNow(69),
    advisingDeadline: daysFromNow(-1),
    swapDeadline: daysFromNow(80),
  });

  // Omar's latest results: MATH 101 A (1.0), PHYS 101 C after a failed first try (3.0),
  // CSEN 102 FA (5.0), NETW 501 FF (5.0). Calculated GPA: 14 / 4 = 3.5
  await AcademicRecord.create({
    student: users.omar._id,
    studentId: '58-1001',
    entries: [
      entry(courses['MATH 101'], '2023/2024', 'Winter', 'A'),
      entry(courses['PHYS 101'], '2023/2024', 'Winter', 'F'),
      entry(courses['PHYS 101'], '2023/2024', 'Winter', 'C', 'First Makeup'),
      entry(courses['CSEN 102'], '2023/2024', 'Spring', 'FA'),
      entry(courses['NETW 501'], '2024/2025', 'Winter', 'FF'),
    ],
  });

  // Nour: a draft schedule, and an extra-hours request a minute in the future (her newest update)
  const nourExtraHoursAt = daysFromNow(1 / (24 * 60));
  await Schedule.create({ student: users.nour._id, termId: term._id, studentType: 'advising', status: 'Draft' });
  await ExtraHoursRequest.collection.insertOne({
    student: users.nour._id,
    decision: 'Pending',
    createdAt: nourExtraHoursAt,
    updatedAt: nourExtraHoursAt,
  });

  // CSEN semester 5 groups in the running term (preferred groups, req 57)
  const lectureGroup = await LectureGroup.create({ termId: term._id, major: 'CSEN', semester: 5, lectureGroupNum: 1 });
  await TutorialGroup.create({ lectureGroupId: lectureGroup._id, tutorialNum: 3, status: 'Published' });
  await TutorialGroup.create({ lectureGroupId: lectureGroup._id, tutorialNum: 4, status: 'Draft' });

  const tokens = {};
  for (const who of ['advisor', 'otherAdvisor', 'coordinator', 'administrator', 'omar', 'nour', 'laila']) {
    tokens[who] = (await login(users[who])).accessToken;
  }
  return { users, tokens, courses, term, closedTerm, nourExtraHoursAt };
}
