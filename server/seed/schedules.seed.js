// Team 4 test data for reqs 31-34: standard schedule templates + one normal student's schedule.
// Builds on Team 3 data created through the API first (Team 4 Postman collection, folder "1. Setup"):
// courses CSEN 102, MATH 103, PHYS 101, each with an offering and slots in the given term.
//
// Run from server/:  node seed/schedules.seed.js <termId> [draft]
//   draft -> the student's schedule is saved as Draft instead of Processed (students then get 404)
//
// Safe to rerun: it first deletes only what it created before (its own templates, which have no
// createdBy, and the test student's schedule in that term). Templates made through the API are kept.
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import Course from '../src/modules/courses/courses.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';
import {
  LectureGroup, LectureGroupSlot, TutorialGroup, TutorialGroupSlot, Schedule, ScheduleSlot,
} from '../src/modules/schedules/schedules.model.js';

const STUDENT_EMAIL = 'test.normal@student.guc.edu.eg';
const MAJOR = 'CSEN';
const SEMESTER = 1;

// Lecture group number -> its lecture slots ("<course code> <type> <group number>")
const LECTURE_GROUPS = {
  1: ['CSEN 102 Lecture 1', 'MATH 103 Lecture 1'],
  2: ['CSEN 102 Lecture 2', 'MATH 103 Lecture 2'],
  3: ['CSEN 102 Lecture 1', 'PHYS 101 Lecture 1'],
};

// Tutorial groups; the student is put in L1/T1
const TUTORIAL_GROUPS = [
  { lecture: 1, num: 1, status: 'Published', slots: ['CSEN 102 Tutorial 1', 'CSEN 102 Lab 1', 'MATH 103 Tutorial 1'] }, // the student's group
  { lecture: 1, num: 2, status: 'Published', slots: ['CSEN 102 Tutorial 2', 'CSEN 102 Lab 2', 'MATH 103 Tutorial 2'] }, // same courses -> swap option
  { lecture: 2, num: 3, status: 'Published', slots: ['CSEN 102 Tutorial 3', 'CSEN 102 Lab 3', 'MATH 103 Tutorial 3'] }, // same courses -> swap option
  { lecture: 3, num: 4, status: 'Published', slots: ['CSEN 102 Tutorial 1', 'CSEN 102 Lab 1', 'PHYS 101 Tutorial 1'] }, // PHYS instead of MATH -> not an option
  { lecture: 2, num: 5, status: 'Draft', slots: ['CSEN 102 Tutorial 3', 'CSEN 102 Lab 3', 'MATH 103 Tutorial 3'] },     // draft template -> not an option
];

const [termId, mode] = process.argv.slice(2);
if (!termId || !mongoose.isValidObjectId(termId)) {
  console.error('Usage: node seed/schedules.seed.js <termId> [draft]');
  process.exit(1);
}

try {
  await connectDB();

  const term = await AcademicTerm.findById(termId);
  if (!term) throw new Error(`No academic term with id ${termId}`);
  const student = await User.findOne({ gucEmail: STUDENT_EMAIL });
  if (!student) throw new Error(`${STUDENT_EMAIL} not found: run node seed/createTestUsers.js first`);

  // "CSEN 102 Lecture 1" -> that slot's id in this term
  const courses = await Course.find({ code: { $in: ['CSEN 102', 'MATH 103', 'PHYS 101'] } });
  const codeOf = new Map(courses.map((course) => [String(course._id), course.code]));
  const slots = await Slot.find({ term: termId, course: { $in: courses.map((course) => course._id) } });
  const slotId = (name) => {
    const [dept, number, type, group] = name.split(' ');
    const slot = slots.find((s) =>
      codeOf.get(String(s.course)) === `${dept} ${number}` && s.type === type && s.groupNumber === Number(group));
    if (!slot) throw new Error(`Missing slot "${name}" in this term: create the offerings first (Postman folder "1. Setup")`);
    return slot._id;
  };

  // 1. Remove what an earlier run created
  const oldLectureGroups = await LectureGroup.find({ termId, major: MAJOR, semester: SEMESTER, createdBy: null });
  const oldTutorialGroups = await TutorialGroup.find({ lectureGroupId: { $in: oldLectureGroups.map((g) => g._id) } });
  const oldSchedules = await Schedule.find({ student: student._id, termId });
  await ScheduleSlot.deleteMany({ scheduleId: { $in: oldSchedules.map((s) => s._id) } });
  await Schedule.deleteMany({ _id: { $in: oldSchedules.map((s) => s._id) } });
  await TutorialGroupSlot.deleteMany({ tutorialGroupId: { $in: oldTutorialGroups.map((g) => g._id) } });
  await TutorialGroup.deleteMany({ _id: { $in: oldTutorialGroups.map((g) => g._id) } });
  await LectureGroupSlot.deleteMany({ lectureGroupId: { $in: oldLectureGroups.map((g) => g._id) } });
  await LectureGroup.deleteMany({ _id: { $in: oldLectureGroups.map((g) => g._id) } });

  // 2. Templates: lecture groups, then tutorial groups, each with its slots
  const lectureGroupIds = {};
  for (const [num, names] of Object.entries(LECTURE_GROUPS)) {
    const group = await LectureGroup.create({ termId, major: MAJOR, semester: SEMESTER, lectureGroupNum: Number(num) });
    lectureGroupIds[num] = group._id;
    await LectureGroupSlot.insertMany(names.map((name) => ({ lectureGroupId: group._id, slotId: slotId(name) })));
  }
  const tutorialGroupIds = {};
  for (const { lecture, num, status, slots: names } of TUTORIAL_GROUPS) {
    const group = await TutorialGroup.create({ lectureGroupId: lectureGroupIds[lecture], tutorialNum: num, status });
    tutorialGroupIds[num] = group._id;
    await TutorialGroupSlot.insertMany(names.map((name) => ({ tutorialGroupId: group._id, slotId: slotId(name) })));
  }

  // 3. The test student: a normal CSEN semester 1 student in L1/T1
  //    (seats are not counted here; assigning through req 30 does that)
  await User.updateOne({ _id: student._id }, { $set: { major: MAJOR, currentSemester: SEMESTER, studentType: 'normal' } });
  const status = mode === 'draft' ? 'Draft' : 'Processed';
  const schedule = await Schedule.create({
    student: student._id,
    termId,
    studentType: 'normal',
    tutorialGroupId: tutorialGroupIds[1],
    status,
    processedAt: status === 'Processed' ? new Date() : undefined,
  });
  const scheduleSlotIds = [...LECTURE_GROUPS[1], ...TUTORIAL_GROUPS[0].slots].map(slotId);
  await ScheduleSlot.insertMany(scheduleSlotIds.map((id) => ({ scheduleId: schedule._id, slotId: id })));

  console.log(`Term: ${term.season} ${term.academicYear}`);
  console.log(`Templates: L1/T1, L1/T2, L2/T3, L3/T4 (published), L2/T5 (draft)`);
  console.log(`${STUDENT_EMAIL}: ${status} schedule in L1/T1 with ${scheduleSlotIds.length} slots`);
  console.log('Expected: req 32 total 14 credit hours; req 34 swap options L1/T2 and L2/T3');
} catch (err) {
  console.error('Failed:', err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
