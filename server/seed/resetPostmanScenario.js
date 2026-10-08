// Removes what the "GUC Advising" Postman collection created, so it can be run again from the start:
// in ONE term, every student schedule, group timetable and course offering; and the scenario's
// courses for the given code suffixes (CSEN <s>, MATH <s>, CSEN 9<s>, CSEN 7<s>, CSEN 6<s>,
// CSEN 5<s>, MATH 7<s>). Nothing else is touched. Use it only on a term kept for these tests.
//
// Run from the server folder:
//   node seed/resetPostmanScenario.js <termId> <codeSuffix> [more suffixes...]
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import Course from '../src/modules/courses/courses.model.js';
import CourseOffering from '../src/modules/courseOfferings/courseOfferings.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';
import OfferingInstructor from '../src/modules/courseOfferings/offeringInstructors.model.js';
import {
  LectureGroup, LectureGroupSlot, TutorialGroup, TutorialGroupSlot, Schedule, ScheduleSlot,
} from '../src/modules/schedules/schedules.model.js';

const [termId, ...suffixes] = process.argv.slice(2);
if (!mongoose.isValidObjectId(termId) || !suffixes.length || !suffixes.every((s) => /^\d{3}$/.test(s))) {
  console.error('Usage: node seed/resetPostmanScenario.js <termId> <codeSuffix (3 digits)> [more suffixes...]');
  process.exit(1);
}

const codesFor = (s) => [`CSEN ${s}`, `MATH ${s}`, `CSEN 9${s}`, `CSEN 7${s}`, `CSEN 6${s}`, `CSEN 5${s}`, `MATH 7${s}`];
const count = async (label, query) => console.log(`${String((await query).deletedCount).padStart(4)}  ${label}`);

try {
  await connectDB();
  const term = await AcademicTerm.findById(termId);
  if (!term) throw new Error(`No academic term with id ${termId}`);
  console.log(`Resetting ${term.name} and the courses with suffix ${suffixes.join(', ')}`);

  // 1. student schedules of the term
  const scheduleIds = await Schedule.distinct('_id', { termId });
  await count('schedule slots', ScheduleSlot.deleteMany({ scheduleId: { $in: scheduleIds } }));
  await count('schedules', Schedule.deleteMany({ _id: { $in: scheduleIds } }));

  // 2. group timetables (templates) of the term
  const lectureGroupIds = await LectureGroup.distinct('_id', { termId });
  const tutorialGroupIds = await TutorialGroup.distinct('_id', { lectureGroupId: { $in: lectureGroupIds } });
  await count('tutorial group slots', TutorialGroupSlot.deleteMany({ tutorialGroupId: { $in: tutorialGroupIds } }));
  await count('tutorial groups', TutorialGroup.deleteMany({ _id: { $in: tutorialGroupIds } }));
  await count('lecture group slots', LectureGroupSlot.deleteMany({ lectureGroupId: { $in: lectureGroupIds } }));
  await count('lecture groups', LectureGroup.deleteMany({ _id: { $in: lectureGroupIds } }));

  // 3. course offerings of the term, with their slots and instructor links
  const offeringIds = await CourseOffering.distinct('_id', { term: termId });
  await count('slots', Slot.deleteMany({ term: termId }));
  await count('offering instructor links', OfferingInstructor.deleteMany({ offering: { $in: offeringIds } }));
  await count('course offerings', CourseOffering.deleteMany({ _id: { $in: offeringIds } }));

  // 4. the scenario's courses (deleted ones included), unless another term still offers them
  const courses = await Course.find({ code: { $in: suffixes.flatMap(codesFor) } }).select('code');
  const stillOffered = await CourseOffering.distinct('course', { course: { $in: courses.map((c) => c._id) } });
  const removable = courses.filter((c) => !stillOffered.some((id) => String(id) === String(c._id)));
  const ids = removable.map((c) => c._id);
  await Course.updateMany({ prerequisites: { $in: ids } }, { $pull: { prerequisites: { $in: ids } } });
  await count(`courses (${removable.map((c) => c.code).join(', ') || 'none'})`, Course.deleteMany({ _id: { $in: ids } }));
  if (removable.length !== courses.length) console.log('      kept courses that another term still offers');
} catch (err) {
  console.error('Failed:', err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
