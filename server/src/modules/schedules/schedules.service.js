// Service: loads data, applies the rules, throws errors
import {
  Schedule, ScheduleSlot, TutorialGroup, LectureGroup, LectureGroupSlot, TutorialGroupSlot,
} from './schedules.model.js';
import {
  canViewSchedule, totalCreditHours, buildWeek, daysOff, groupLabel,
  slotsForCourse, sortCourseSlots, normalizeCourseCode, courseCodeSet, sameCourseSet,
} from './schedules.rules.js';
import { findUserById } from '../users/users.service.js';
import { findSlotsByIds } from '../courseOfferings/courseOfferings.service.js';
import { NotFoundError, ForbiddenError } from '../../core/errors/AppError.js';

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

// Helper (reqs 31, 33, 34, 49): every slot in a schedule, with its course (from Team 3's
// findSlotsByIds), flattened into what the student sees
async function loadScheduleSlots(scheduleId) {
  const slotIds = await ScheduleSlot.distinct('slotId', { scheduleId });
  return toStudentSlots(await findSlotsByIds(slotIds));
}

// Team 3's populated slots → the fields a student sees (also used for other groups' slots, req 34)
function toStudentSlots(slots) {
  return slots.map((slot) => ({
    slotId: slot._id,
    courseCode: slot.course?.code,
    courseName: slot.course?.name,
    type: slot.type,                    // Lecture / Tutorial / Lab
    groupNumber: slot.groupNumber,      // e.g. Tutorial 7
    day: slot.day,                      // Sat … Thu
    startTime: slot.startTime,
    endTime: slot.endTime,
    room: slot.room,                    // the "location" in req 31
    instructor: slot.instructor?.name ?? null, // populated by Team 3; optional on a slot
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

// req 33 — my lecture, tutorial and lab slots for one registered course
export async function getMyCourseDetails(user, courseCode, termId) {
  const schedule = await findVisibleSchedule(user.id, termId, user);

  const slots = slotsForCourse(await loadScheduleSlots(schedule._id), courseCode);
  if (slots.length === 0) {
    throw new NotFoundError(`${normalizeCourseCode(courseCode)} is not in your schedule`);
  }

  return {
    termId: schedule.termId,
    course: { code: slots[0].courseCode, name: slots[0].courseName },
    slots: sortCourseSlots(slots),
  };
}

// req 34 — other groups in my term with exactly my courses, each with its full weekly timetable
// (read-only in Sprint 1; submitting a swap is Sprint 2, which reuses this matching)
export async function getMySwapGroups(user) {
  const schedule = await findVisibleSchedule(user.id, undefined, user);
  if (schedule.studentType !== 'normal') {
    throw new ForbiddenError('Only normal students can swap groups');
  }
  if (!schedule.tutorialGroupId) {
    return { termId: schedule.termId, currentGroup: null, groups: [] };
  }

  // 1. my course set
  const myCourses = courseCodeSet(await loadScheduleSlots(schedule._id));

  // 2. every other published tutorial group in the same term (with its lecture group)
  const lectureGroups = await LectureGroup.find({ termId: schedule.termId }).lean();
  const lectureGroupById = new Map(lectureGroups.map((group) => [String(group._id), group]));
  const tutorialGroups = await TutorialGroup.find({
    lectureGroupId: { $in: lectureGroups.map((group) => group._id) },
    status: 'Published', // only groups students can actually be assigned to (req 30)
  }).lean();

  const mine = tutorialGroups.find((group) => String(group._id) === String(schedule.tutorialGroupId))
    ?? await TutorialGroup.findById(schedule.tutorialGroupId).lean();
  const myLectureGroup = mine && (lectureGroupById.get(String(mine.lectureGroupId))
    ?? await LectureGroup.findById(mine.lectureGroupId).lean());
  const currentGroup = myLectureGroup ? groupLabel(myLectureGroup.lectureGroupNum, mine.tutorialNum) : null;

  const candidates = tutorialGroups.filter((group) => String(group._id) !== String(schedule.tutorialGroupId));
  if (candidates.length === 0) return { termId: schedule.termId, currentGroup, groups: [] };

  // 3. their slots: lecture group slots + tutorial group slots, loaded in one go (no query per group)
  const [lectureLinks, tutorialLinks] = await Promise.all([
    LectureGroupSlot.find({ lectureGroupId: { $in: candidates.map((group) => group.lectureGroupId) } }).lean(),
    TutorialGroupSlot.find({ tutorialGroupId: { $in: candidates.map((group) => group._id) } }).lean(),
  ]);
  const allSlotIds = [...new Set([...lectureLinks, ...tutorialLinks].map((link) => String(link.slotId)))];
  const slotById = new Map(toStudentSlots(await findSlotsByIds(allSlotIds)).map((slot) => [String(slot.slotId), slot]));

  const slotsOf = (links, key, id) => links
    .filter((link) => String(link[key]) === String(id))
    .map((link) => slotById.get(String(link.slotId)))
    .filter(Boolean);

  // 4. keep groups whose course set is exactly mine (no extra, no missing course)
  const groups = [];
  for (const group of candidates) {
    const lectureGroup = lectureGroupById.get(String(group.lectureGroupId));
    const slots = [
      ...slotsOf(lectureLinks, 'lectureGroupId', group.lectureGroupId),
      ...slotsOf(tutorialLinks, 'tutorialGroupId', group._id),
    ];
    if (!sameCourseSet(myCourses, courseCodeSet(slots))) continue;

    groups.push({
      tutorialGroupId: group._id,
      group: groupLabel(lectureGroup.lectureGroupNum, group.tutorialNum),
      lectureGroupNum: lectureGroup.lectureGroupNum,
      tutorialNum: group.tutorialNum,
      slots,
      week: buildWeek(slots),
      daysOff: daysOff(slots),
    });
  }
  groups.sort((a, b) => a.lectureGroupNum - b.lectureGroupNum || a.tutorialNum - b.tutorialNum);

  return { termId: schedule.termId, currentGroup, groups };
}

// req 32 — my registered courses + total credit hours
export async function getMyCourses(user, termId) {
  const schedule = await findVisibleSchedule(user.id, termId, user);

  // schedule → slots (with their course, from Team 3) → distinct courses.
  // A course's lecture, tutorial and lab are separate slots, so the Map keeps each course once.
  const slotIds = await ScheduleSlot.distinct('slotId', { scheduleId: schedule._id });
  const slots = await findSlotsByIds(slotIds);
  const byId = new Map();
  for (const { course } of slots) {
    if (course) {
      byId.set(String(course._id), {
        courseId: course._id,
        code: course.code,
        name: course.name,
        creditHours: course.creditHours,
      });
    }
  }
  const courses = [...byId.values()].sort((a, b) => a.code.localeCompare(b.code));

  return {
    termId: schedule.termId,
    courses,
    totalCreditHours: totalCreditHours(courses),
  };
}
