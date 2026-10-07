// Service: loads data, applies the rules, throws errors
import mongoose from 'mongoose';
import { Schedule, ScheduleSlot, TutorialGroup, LectureGroup } from './schedules.model.js';
import { canViewSchedule, totalCreditHours, buildWeek, daysOff, groupLabel } from './schedules.rules.js';
import { findUserById } from '../users/users.service.js';
import { NotFoundError, ForbiddenError } from '../../core/errors/AppError.js';

// Team 3's slots with their course populated.
// TODO: Team 3 has no Slot/Course module yet. When it exists, replace this body with a call to
// their service (e.g. slots.service findSlotsByIds) — this is the only place we touch their models.
async function findSlotsWithCourse(slotIds) {
  return mongoose.model('Slot')
    .find({ _id: { $in: slotIds } })
    .populate('course', 'code name creditHours')
    .lean();
}

// req.user only has { id, name, email, role }; students also need their studentType for the rule
async function toViewer(user) {
  if (user.role !== 'student') return { id: user.id, role: user.role };
  const account = await findUserById(user.id);
  return { id: user.id, role: user.role, studentType: account?.studentType };
}

// The student's schedule for a term (or their latest one), if the viewer may see it
async function findVisibleSchedule(studentId, termId, user) {
  const filter = { student: studentId };
  if (termId) filter.termId = termId;
  const schedule = await Schedule.findOne(filter).sort({ createdAt: -1 }).lean();
  if (!schedule) throw new NotFoundError('No schedule found');

  const viewer = await toViewer(user);
  if (!canViewSchedule(viewer, schedule)) {
    const isOwn = String(schedule.student) === String(viewer.id);
    throw isOwn
      ? new NotFoundError('Your schedule is not available yet')   // own, but still a hidden draft
      : new ForbiddenError('You are not allowed to view this schedule');
  }
  return schedule;
}

// Helper (reqs 31, 33, 49): every slot in a schedule, with its course,
// flattened into what the student sees
async function loadScheduleSlots(scheduleId) {
  const slotIds = await ScheduleSlot.distinct('slotId', { scheduleId });
  const slots = await findSlotsWithCourse(slotIds);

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
export async function getScheduleView(studentId, termId, user) {
  const schedule = await findVisibleSchedule(studentId, termId, user);

  // the group label, e.g. "L1/T3" (normal students only)
  let group = null;
  if (schedule.tutorialGroupId) {
    const tutorialGroup = await TutorialGroup.findById(schedule.tutorialGroupId).lean();
    const lectureGroup = tutorialGroup && await LectureGroup.findById(tutorialGroup.lectureGroupId).lean();
    if (lectureGroup) group = groupLabel(lectureGroup.lectureGroupNum, tutorialGroup.tutorialNum);
  }

  // slots → weekly calendar + days off
  const slots = await loadScheduleSlots(schedule._id);
  return {
    scheduleId: schedule._id,
    studentId: schedule.student,
    termId: schedule.termId,
    studentType: schedule.studentType,
    status: schedule.status,
    group,
    slots,
    week: buildWeek(slots),
    daysOff: daysOff(slots),
  };
}

// used by publishing (req 27) — the schedules that contain any of these slots, with their status
export async function findSchedulesUsingSlots(slotIds) {
  const scheduleIds = await ScheduleSlot.distinct('scheduleId', { slotId: { $in: slotIds } });
  return Schedule.find({ _id: { $in: scheduleIds } }).select('status').lean();
}

// req 32 — my registered courses + total credit hours
export async function getMyCourses(user, termId) {
  const schedule = await findVisibleSchedule(user.id, termId, user);

  // schedule → slots → distinct courses
  const slotIds = await ScheduleSlot.distinct('slotId', { scheduleId: schedule._id });
  const slots = await findSlotsWithCourse(slotIds);
  const byId = new Map();
  for (const slot of slots) {
    if (slot.course) byId.set(String(slot.course._id), slot.course);
  }
  const courses = [...byId.values()].sort((a, b) => a.code.localeCompare(b.code));

  return {
    termId: schedule.termId,
    courses,
    totalCreditHours: totalCreditHours(courses),
  };
}
