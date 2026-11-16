// Test data for Team 4's Sprint 2 requirements (swaps 35-39, slot changes 40-42, process/reopen 81-82),
// in the upcoming Spring 2026/2027 term, whose advising and swap deadlines are still in the future.
// Only ADDS data and is safe to run again: whatever already exists is reused, nothing is deleted.
//
//   1. CSEN 501 and CSEN 503 offerings (published, CSEN semester 5) with two tutorial (and lab) sections
//   2. Template L1 with tutorial groups T1 and T2 (same courses), both published   -> reqs 28-29 code
//   3. team34.normal1 in L1/T1 and team34.normal2 in L1/T2 (processed, seats taken) -> req 30 code
//   4. team34.advising: an advising schedule that is Ready for Student Review
//
// Needs the accounts from seed/teams34.seed.js (run it first). Run from server/:
//   node seed/team4.sprint2.seed.js
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import Course from '../src/modules/courses/courses.model.js';
import CourseOffering from '../src/modules/courseOfferings/courseOfferings.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';
import {
  LectureGroup, TutorialGroup, Schedule, ScheduleSlot,
} from '../src/modules/schedules/schedules.model.js';
import {
  createLectureGroup, createTutorialGroup, updateTutorialGroup, assignStudents,
} from '../src/modules/schedules/schedules.service.js';

const TERM = { season: 'Spring', academicYear: '2026/2027' };
const MAJOR = 'CSEN';
const SEMESTER = 5;

// [name, type, groupNumber, day, startTime, endTime, lectureGroup] (GUC periods, no clashes inside a group)
const OFFERINGS = {
  'CSEN 501': [
    ['L1', 'Lecture', 1, 'Sat', '10:00', '11:30'],
    ['T1', 'Tutorial', 1, 'Sun', '08:15', '09:45', 1],
    ['T2', 'Tutorial', 2, 'Sun', '11:45', '13:15', 1],
    ['Lab1', 'Lab', 1, 'Mon', '08:15', '09:45', 1],
    ['Lab2', 'Lab', 2, 'Mon', '13:45', '15:15', 1],
  ],
  'CSEN 503': [
    ['L1', 'Lecture', 1, 'Sat', '11:45', '13:15'],
    ['T1', 'Tutorial', 1, 'Tue', '10:00', '11:30', 1],
    ['T2', 'Tutorial', 2, 'Tue', '11:45', '13:15', 1],
  ],
};

const need = async (promise, what) => {
  const value = await promise;
  if (!value) throw new Error(`${what} not found: run the evaluation seed and seed/teams34.seed.js first`);
  return value;
};

try {
  await connectDB();
  const term = await need(AcademicTerm.findOne(TERM), 'Spring 2026/2027 term');
  const admin = await need(User.findOne({ gucEmail: 'admin@guc.edu.eg' }), 'admin@guc.edu.eg');
  const coordinator = await need(User.findOne({ gucEmail: 'coordinator@guc.edu.eg' }), 'coordinator@guc.edu.eg');
  const normal1 = await need(User.findOne({ gucEmail: 'team34.normal1@student.guc.edu.eg' }), 'team34.normal1');
  const normal2 = await need(User.findOne({ gucEmail: 'team34.normal2@student.guc.edu.eg' }), 'team34.normal2');
  const advising = await need(User.findOne({ gucEmail: 'team34.advising@student.guc.edu.eg' }), 'team34.advising');

  // 1. Offerings and their slots ('CSEN 501 T1' -> slot id)
  const slot = {};
  let room = 0;
  for (const [code, slots] of Object.entries(OFFERINGS)) {
    const course = await need(Course.findOne({ code }), code);
    let offering = await CourseOffering.findOne({ course: course._id, term: term._id });
    if (!offering) {
      offering = await CourseOffering.create({
        course: course._id, term: term._id, eligibleGroups: [{ major: MAJOR, semester: SEMESTER }],
        status: 'published', publishedAt: new Date(), publishedBy: admin._id, createdBy: admin._id,
      });
      console.log(`offering   ${code} (published)`);
    }
    for (const [name, type, groupNumber, day, startTime, endTime, lectureGroup] of slots) {
      room += 1;
      let saved = await Slot.findOne({ offering: offering._id, type, groupNumber });
      if (!saved) {
        saved = await Slot.create({
          offering: offering._id, term: term._id, course: course._id, type, groupNumber, lectureGroup,
          major: type === 'Lecture' ? undefined : MAJOR, day, startTime, endTime,
          room: `T4.${room}`, maxCapacity: 25,
        });
      }
      slot[`${code} ${name}`] = String(saved._id);
    }
  }

  // 2. Template L1 with T1 and T2, through the same code as the Coordinator's screens (reqs 28-29)
  let lectureGroup = await LectureGroup.findOne({ termId: term._id, major: MAJOR, semester: SEMESTER, lectureGroupNum: 1 });
  if (!lectureGroup) {
    const created = await createLectureGroup({
      termId: String(term._id), major: MAJOR, semester: SEMESTER, lectureGroupNum: 1,
      slotIds: [slot['CSEN 501 L1'], slot['CSEN 503 L1']],
    }, String(coordinator._id));
    lectureGroup = await LectureGroup.findById(created.lectureGroupId ?? created._id);
    console.log('template   L1');
  }
  const tutorialGroups = {};
  for (const [num, names] of [[1, ['CSEN 501 T1', 'CSEN 501 Lab1', 'CSEN 503 T1']], [2, ['CSEN 501 T2', 'CSEN 501 Lab2', 'CSEN 503 T2']]]) {
    let group = await TutorialGroup.findOne({ lectureGroupId: lectureGroup._id, tutorialNum: num });
    if (!group) {
      const created = await createTutorialGroup({
        lectureGroupId: String(lectureGroup._id), tutorialNum: num, slotIds: names.map((n) => slot[n]),
      }, String(coordinator._id));
      group = await TutorialGroup.findById(created.tutorialGroupId);
      console.log(`template   L1/T${num}`);
    }
    if (group.status !== 'Published') {
      await updateTutorialGroup(String(group._id), { status: 'Published' }, String(coordinator._id));
      console.log(`published  L1/T${num}`);
    }
    tutorialGroups[num] = group;
  }

  // 3. The two normal students, through the same code as req 30 (processed schedule + seats)
  for (const [student, num] of [[normal1, 1], [normal2, 2]]) {
    if (await Schedule.exists({ student: student._id, termId: term._id })) continue;
    await assignStudents({
      termId: String(term._id), tutorialGroupId: String(tutorialGroups[num]._id), studentIds: [String(student._id)],
    }, String(coordinator._id));
    console.log(`assigned   ${student.gucEmail} -> L1/T${num}`);
  }

  // 4. The advising student: a completed schedule, Ready for Student Review
  if (!await Schedule.exists({ student: advising._id, termId: term._id })) {
    const schedule = await Schedule.create({
      student: advising._id, termId: term._id, studentType: 'advising', status: 'Ready for Student Review',
      createdBy: coordinator._id, updatedBy: coordinator._id,
    });
    const names = ['CSEN 501 L1', 'CSEN 501 T2', 'CSEN 501 Lab2', 'CSEN 503 L1', 'CSEN 503 T2'];
    await ScheduleSlot.insertMany(names.map((n) => ({ scheduleId: schedule._id, slotId: slot[n] })));
    console.log(`advising   ${advising.gucEmail}: Ready for Student Review (schedule ${schedule._id})`);
  }

  console.log('\nTerm: Spring 2026/2027  (advising deadline', term.advisingDeadline.toISOString().slice(0, 10),
    '| swap deadline', term.swapDeadline.toISOString().slice(0, 10) + ')');
  console.log('Log in with team34.normal1 / team34.normal2 / team34.advising @student.guc.edu.eg, password Password1234!');
} catch (err) {
  console.error('Failed:', err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
