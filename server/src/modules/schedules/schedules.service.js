// Service: all business logic; the only file that uses the model
// Service: loads data, applies the rules, throws errors
import mongoose from 'mongoose';
import { Schedule, ScheduleSlot,TutorialGroup, LectureGroup} from './schedules.model.js';
import { canViewSchedule, totalCreditHours } from './schedules.rules.js';
import { canViewSchedule, totalCreditHours, buildWeek, daysOff } from './schedules.rules.js';

// Error with an HTTP status — app.js's error handler reads err.status
const httpError = (status, message) => Object.assign(new Error(message), { status });

// req 32 — my registered courses + total credit hours
export async function getMyCourses(user, termId) {
  // 1. find my schedule (a specific term, or the latest one)
  const filter = { studentId: user._id };
  if (termId) filter.termId = termId;
  const schedule = await Schedule.findOne(filter).sort({ createdAt: -1 }).lean();
  if (!schedule) throw httpError(404, 'You have no schedule yet');

  // 2. same visibility rule as req 31
  if (!canViewSchedule(user, schedule)) {
    throw httpError(404, 'Your schedule is not available yet');
  }

  // 3. schedule → slots → distinct courses (Team 3's Slot and Course)
  const slotIds = await ScheduleSlot.distinct('slotId', { scheduleId: schedule._id });
  const courseIds = await mongoose.model('Slot').distinct('course', { _id: { $in: slotIds } });
  const courses = await mongoose.model('Course')
    .find({ _id: { $in: courseIds } })
    .select('code name creditHours')
    .sort({ code: 1 })
    .lean();

  // 4. add up the hours with the rule
  return {
    termId: schedule.termId,
    courses,
    totalCreditHours: totalCreditHours(courses),
  };
}

// Helper (reqs 31, 33, 49): every slot in a schedule, with its course,
// flattened into what the student sees
async function loadScheduleSlots(scheduleId) {
  const slotIds = await ScheduleSlot.distinct('slotId', { scheduleId });
  const slots = await mongoose.model('Slot')
    .find({ _id: { $in: slotIds } })
    .populate('course', 'code name creditHours')
    .lean();

  return slots.map((slot) => ({
    slotId: slot._id,
    courseCode: slot.course?.code,
    courseName: slot.course?.name,
    type: slot.type,              // Lecture / Tutorial / Lab
    groupNo: slot.groupNo,
    day: slot.day,
    startTime: slot.startTime,
    endTime: slot.endTime,
    room: slot.room,              // the "location" in req 31
    instructor: slot.instructor,
  }));
}

// req 31 — a student's weekly schedule (used by /schedules/me AND /students/:studentId/schedule)
export async function getScheduleView(studentId, termId, viewer) {
  // 0. reject bad ids instead of crashing with a 500
  if (!mongoose.isValidObjectId(studentId)) throw httpError(400, 'Invalid student id');
  if (termId && !mongoose.isValidObjectId(termId)) throw httpError(400, 'Invalid term id');

  // 1. find the schedule (a specific term, or the latest one)
  const filter = { studentId };
  if (termId) filter.termId = termId;
  const schedule = await Schedule.findOne(filter).sort({ createdAt: -1 }).lean();
  if (!schedule) throw httpError(404, 'No schedule found');

  // 2. visibility rule
  if (!canViewSchedule(viewer, schedule)) {
    const isOwn = String(schedule.studentId) === String(viewer._id);
    throw isOwn
      ? httpError(404, 'Your schedule is not available yet')     // own, but still a hidden draft
      : httpError(403, 'You are not allowed to view this schedule');
  }

  // 3. the group label, e.g. "L1/T3" (normal students only)
  let group = null;
  if (schedule.tutorialGroupId) {
    const tutorialGroup = await TutorialGroup.findById(schedule.tutorialGroupId).lean();
    const lectureGroup = tutorialGroup && await LectureGroup.findById(tutorialGroup.lectureGroupId).lean();
    if (lectureGroup) group = `L${lectureGroup.lectureGroupNum}/T${tutorialGroup.tutorialNum}`;
  }

  // 4. slots → weekly calendar + days off
  const slots = await loadScheduleSlots(schedule._id);
  return {
    scheduleId: schedule._id,
    studentId: schedule.studentId,
    termId: schedule.termId,
    studentType: schedule.studentType,
    status: schedule.status,
    group,
    slots,
    week: buildWeek(slots),
    daysOff: daysOff(slots),
  };
}