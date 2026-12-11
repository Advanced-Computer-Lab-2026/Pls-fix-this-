// Service: loads data, applies the rules, throws errors
import mongoose from 'mongoose';
import {
  Schedule, ScheduleSlot, TutorialGroup, LectureGroup, LectureGroupSlot, TutorialGroupSlot,
} from './schedules.model.js';
import {
  canViewSchedule, totalCreditHours, buildWeek, daysOff, groupLabel,
  slotsForCourse, sortCourseSlots, normalizeCourseCode, courseCodeSet, sameCourseSet,
  LECTURE_GROUP_TYPES, TUTORIAL_GROUP_TYPES, allOfType, findClashes, slotLabel, templateBlocker,
  missingMeetings, duplicateGroups, missingLectures, wrongLectureGroup,
  freePeriods, commonPeriods, clashesWith, missingComponents, diffIds, assignBlocker, weekGrid, dayName,
  processBlockers, reopenBlockers, takenByTemplate,
} from './schedules.rules.js';
import { renderWeekPdf } from '../../shared/services/pdf.service.js';
import {
  findSlotsByIds, findSlots, findOfferings, reserveSeats, releaseSeats, GUC_SLOTS as GUC_PERIODS,
} from '../courseOfferings/courseOfferings.service.js';
import { getTermById, assertBeforeDeadline } from '../academicTerms/academicTerms.service.js';
import { AppError, NotFoundError, ForbiddenError, ConflictError } from '../../core/errors/AppError.js';
import { findUserById, findStudents } from '../users/users.service.js';
// req 81: pending slot-change requests (the slot-changes module also imports this service; that's fine
// because each only calls the other inside functions, never while the files are loading)
import { countPendingSlotChanges } from '../slot-changes/slot-changes.service.js';
// req 81 blockers and history (Teams 2 and 5), and notifications
import { listRequests as listExtraHoursRequests } from '../extra-hours/extra-hours.service.js';
import { findStudentsWithPendingRemoval } from '../mandatory-removals/mandatory-removals.service.js';
import { logScheduleAction } from '../activity-history/activity-history.service.js';
import { notifyStudent, notifyStudents } from '../notifications/notifications.service.js';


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

// used by course offerings (req 26) — removes slots that are being deleted from every student
// schedule and group timetable, so nothing points to a slot that no longer exists.
// Runs inside the caller's transaction (pass its session). No seats are released: the slot itself,
// with its seat count, is deleted by course offerings.
export async function removeSlotsFromSchedules(slotIds, { session } = {}) {
  const filter = { slotId: { $in: slotIds } };
  // one after the other: operations of one transaction can't run in parallel
  const scheduleSlots = await ScheduleSlot.deleteMany(filter, { session });
  const lectureGroupSlots = await LectureGroupSlot.deleteMany(filter, { session });
  const tutorialGroupSlots = await TutorialGroupSlot.deleteMany(filter, { session });
  return {
    scheduleSlots: scheduleSlots.deletedCount,
    lectureGroupSlots: lectureGroupSlots.deletedCount,
    tutorialGroupSlots: tutorialGroupSlots.deletedCount,
  };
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

// Helper (reqs 34, 35-39): the full weekly timetable of tutorial groups (their lecture group's slots +
// their own slots), loaded in one go (no query per group). Groups whose lecture group is missing are
// left out. Returns [{ tutorialGroupId, termId, status, group, lectureGroupNum, tutorialNum, slots, week, daysOff }]
async function loadGroupTimetables(tutorialGroups) {
  if (tutorialGroups.length === 0) return [];
  const lectureGroups = await LectureGroup.find({
    _id: { $in: tutorialGroups.map((group) => group.lectureGroupId) },
  }).lean();
  const lectureGroupById = new Map(lectureGroups.map((group) => [String(group._id), group]));

  const [lectureLinks, tutorialLinks] = await Promise.all([
    LectureGroupSlot.find({ lectureGroupId: { $in: lectureGroups.map((group) => group._id) } }).lean(),
    TutorialGroupSlot.find({ tutorialGroupId: { $in: tutorialGroups.map((group) => group._id) } }).lean(),
  ]);
  const allSlotIds = [...new Set([...lectureLinks, ...tutorialLinks].map((link) => String(link.slotId)))];
  const slotById = new Map(toStudentSlots(await findSlotsByIds(allSlotIds)).map((slot) => [String(slot.slotId), slot]));

  const slotsOf = (links, key, id) => links
    .filter((link) => String(link[key]) === String(id))
    .map((link) => slotById.get(String(link.slotId)))
    .filter(Boolean);

  const timetables = [];
  for (const group of tutorialGroups) {
    const lectureGroup = lectureGroupById.get(String(group.lectureGroupId));
    if (!lectureGroup) continue;
    const slots = [
      ...slotsOf(lectureLinks, 'lectureGroupId', group.lectureGroupId),
      ...slotsOf(tutorialLinks, 'tutorialGroupId', group._id),
    ];
    timetables.push({
      tutorialGroupId: group._id,
      termId: lectureGroup.termId,
      status: group.status,
      group: groupLabel(lectureGroup.lectureGroupNum, group.tutorialNum),
      lectureGroupNum: lectureGroup.lectureGroupNum,
      tutorialNum: group.tutorialNum,
      slots,
      week: buildWeek(slots),
      daysOff: daysOff(slots),
    });
  }
  return timetables.sort((a, b) => a.lectureGroupNum - b.lectureGroupNum || a.tutorialNum - b.tutorialNum);
}

// Helper (reqs 34, 35, 36): a normal student's current group label, and the other published groups of
// the same term and major whose course-code set is exactly theirs (no extra, no missing course)
async function findSwapOptions(schedule) {
  const myCourses = courseCodeSet(await loadScheduleSlots(schedule._id));
  const lectureGroups = await LectureGroup.find({ termId: schedule.termId }).lean();
  const tutorialGroups = await TutorialGroup.find({
    lectureGroupId: { $in: lectureGroups.map((group) => group._id) },
    status: 'Published', // only groups students can actually be assigned to (req 30)
  }).lean();

  const mine = tutorialGroups.find((group) => String(group._id) === String(schedule.tutorialGroupId))
    ?? await TutorialGroup.findById(schedule.tutorialGroupId).lean();
  const myLectureGroup = mine && (lectureGroups.find((g) => String(g._id) === String(mine.lectureGroupId))
    ?? await LectureGroup.findById(mine.lectureGroupId).lean());
  const currentGroup = myLectureGroup ? groupLabel(myLectureGroup.lectureGroupNum, mine.tutorialNum) : null;

  // only groups of the student's own major: another major's group can have the same courses and label
  const myMajorLectureIds = new Set(lectureGroups
    .filter((group) => myLectureGroup && group.major === myLectureGroup.major)
    .map((group) => String(group._id)));
  const candidates = tutorialGroups.filter((group) => String(group._id) !== String(schedule.tutorialGroupId)
    && myMajorLectureIds.has(String(group.lectureGroupId)));
  const groups = (await loadGroupTimetables(candidates))
    .filter((timetable) => sameCourseSet(myCourses, courseCodeSet(timetable.slots)));
  return { currentGroup, groups };
}

// req 34 — other groups in my term with exactly my courses, each with its full weekly timetable
// (the same matching decides which groups a swap request may ask for, req 35)
export async function getMySwapGroups(user) {
  // only normal students swap groups (403), whether or not they have a schedule yet
  const viewer = await toViewer(user);
  if (viewer.studentType !== 'normal') {
    throw new ForbiddenError('Only normal students can swap groups');
  }
  const schedule = await findVisibleSchedule(user.id, undefined, user);
  if (!schedule.tutorialGroupId) {
    return { termId: schedule.termId, currentGroup: null, groups: [] };
  }

  const { currentGroup, groups } = await findSwapOptions(schedule);
  return { termId: schedule.termId, currentGroup, groups };
}

// ---------- Used by the swaps module (reqs 35-39) ----------

// A normal student's swap situation: their latest Processed schedule that has a group, the group's
// label, and the groups they may ask for. null when they have no such schedule (no viewer check here:
// the swaps service only calls this for the logged-in student)
export async function getSwapProfile(studentId) {
  const schedule = await Schedule.findOne({
    student: studentId, studentType: 'normal', status: 'Processed', tutorialGroupId: { $ne: null },
  }).sort({ createdAt: -1 }).lean();
  if (!schedule) return null;

  const { currentGroup, groups } = await findSwapOptions(schedule);
  return {
    scheduleId: schedule._id,
    termId: schedule.termId,
    currentGroupId: schedule.tutorialGroupId,
    currentGroup,
    eligibleGroups: groups,
  };
}

// The full timetable of each tutorial group, by id (Map id -> timetable); unknown ids are left out
export async function getGroupTimetables(tutorialGroupIds) {
  const tutorialGroups = await TutorialGroup.find({ _id: { $in: tutorialGroupIds } }).lean();
  const timetables = await loadGroupTimetables(tutorialGroups);
  return new Map(timetables.map((timetable) => [String(timetable.tutorialGroupId), timetable]));
}

// req 37 — exchange two normal students' groups in a term: their tutorial groups (and with them the
// lecture groups) and every lecture, tutorial and lab slot. Runs inside the caller's transaction
// (pass its session). Both schedules must still be Processed in the expected groups, or it throws 409
// and the caller's transaction is undone. Status, version and seat counts don't change: each slot
// loses one of the two students and gains the other; slots both groups share stay where they are.
//   first, second: { studentId, groupId } — each student and the group they are in now
export async function exchangeStudentGroups(termId, first, second, { session } = {}) {
  // 1. both schedules, still Processed in the groups the caller checked
  const find = ({ studentId, groupId }) => Schedule.findOne({
    student: studentId, termId, studentType: 'normal', status: 'Processed', tutorialGroupId: groupId,
  }).session(session ?? null).lean();
  const a = await find(first);
  const b = await find(second);
  if (!a || !b) throw new ConflictError('A schedule changed meanwhile, so the swap was not made; reload and try again');

  // 2. swap the groups (each update only if the group is still the expected one)
  const moved = [
    await Schedule.updateOne({ _id: a._id, tutorialGroupId: first.groupId }, { $set: { tutorialGroupId: second.groupId } }, { session }),
    await Schedule.updateOne({ _id: b._id, tutorialGroupId: second.groupId }, { $set: { tutorialGroupId: first.groupId } }, { session }),
  ];
  if (moved.some((result) => result.modifiedCount !== 1)) {
    throw new ConflictError('A schedule changed meanwhile, so the swap was not made; reload and try again');
  }

  // 3. exchange the slots: the ones only A has go to B, the ones only B has go to A
  const aSlots = (await ScheduleSlot.distinct('slotId', { scheduleId: a._id }).session(session ?? null)).map(String);
  const bSlots = (await ScheduleSlot.distinct('slotId', { scheduleId: b._id }).session(session ?? null)).map(String);
  const onlyA = aSlots.filter((id) => !bSlots.includes(id));
  const onlyB = bSlots.filter((id) => !aSlots.includes(id));
  await ScheduleSlot.updateMany({ scheduleId: a._id, slotId: { $in: onlyA } }, { $set: { scheduleId: b._id } }, { session });
  await ScheduleSlot.updateMany({ scheduleId: b._id, slotId: { $in: onlyB } }, { $set: { scheduleId: a._id } }, { session });

  return { firstScheduleId: a._id, secondScheduleId: b._id };
}

// Each student's schedule status and group in a term (Map studentId -> { status, tutorialGroupId }),
// used by req 36 to check a requester is still Processed and still in the group they asked from
export async function findStudentGroups(studentIds, termId) {
  const schedules = await Schedule.find({ student: { $in: studentIds }, termId })
    .select('student status tutorialGroupId').lean();
  return new Map(schedules.map((s) => [String(s.student), { status: s.status, tutorialGroupId: s.tutorialGroupId }]));
}

// The normal students whose Processed schedule this term is in one of these tutorial groups (their
// database ids). Used to tell them a swap request wants their group (req 117).
export async function findProcessedStudentsInGroups(termId, tutorialGroupIds) {
  return Schedule.distinct('student', {
    termId, studentType: 'normal', status: 'Processed', tutorialGroupId: { $in: tutorialGroupIds },
  });
}

// Helper (req 32 and other modules): the distinct courses in a schedule, sorted by code.
// schedule → slots (with their course, from Team 3) → distinct courses.
// A course's lecture, tutorial and lab are separate slots, so the Map keeps each course once.
async function loadScheduleCourses(scheduleId) {
  const slotIds = await ScheduleSlot.distinct('slotId', { scheduleId });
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
  return [...byId.values()].sort((a, b) => a.code.localeCompare(b.code));
}

// Used by other modules (Team 5's academic records): the courses of a student's processed
// schedule in one term, or [] when there is none. No viewer check: the caller checks access.
export async function getProcessedCourses(studentId, termId) {
  const schedule = await Schedule.findOne({ student: studentId, termId, status: 'Processed' }).lean();
  return schedule ? loadScheduleCourses(schedule._id) : [];
}

// Used by the exams module (exam clashes): every Processed schedule of a term with the ids of its
// courses -> [{ student, studentType, courseIds: ['...'] }]. Read-only, no viewer check.
export async function listTermRegistrations(termId) {
  const schedules = await Schedule.find({ termId, status: 'Processed' }).select('student studentType').lean();
  if (!schedules.length) return [];
  const links = await ScheduleSlot.find({ scheduleId: { $in: schedules.map((s) => s._id) } }).select('scheduleId slotId').lean();
  const slots = await findSlotsByIds([...new Set(links.map((l) => String(l.slotId)))]);
  const courseOfSlot = new Map(slots.filter((s) => s.course).map((s) => [String(s._id), String(s.course._id)]));
  const coursesOf = new Map(schedules.map((s) => [String(s._id), new Set()]));
  for (const link of links) {
    const course = courseOfSlot.get(String(link.slotId));
    if (course) coursesOf.get(String(link.scheduleId)).add(course);
  }
  return schedules.map((s) => ({ student: s.student, studentType: s.studentType, courseIds: [...coursesOf.get(String(s._id))] }));
}

// req 32 — my registered courses + total credit hours
export async function getMyCourses(user, termId) {
  const schedule = await findVisibleSchedule(user.id, termId, user);
  const courses = await loadScheduleCourses(schedule._id);

  return {
    termId: schedule.termId,
    courses,
    totalCreditHours: totalCreditHours(courses),
  };
}

// ---------- Used by the slot-changes module (reqs 40-42) ----------

// A student's latest schedule, whatever its status, or null (no viewer check: the caller checks access)
export async function findLatestSchedule(studentId) {
  return Schedule.findOne({ student: studentId }).sort({ createdAt: -1 }).lean();
}

// Does this schedule contain this slot?
export async function scheduleHasSlot(scheduleId, slotId) {
  return Boolean(await ScheduleSlot.exists({ scheduleId, slotId }));
}

// ---------- Req 28: standard schedule templates ----------
// A template is a lecture group (the lectures a major + semester shares) plus the tutorial groups
// under it (their tutorials and labs). Both only link to Team 3's slots; no slot is created here.

// Team 3's populated slots → what the coordinator sees while building a template
function toTemplateSlots(slots) {
  const shown = slots.map((slot) => ({
    ...toStudentSlots([slot])[0],
    lectureGroup: slot.lectureGroup ?? null, // tutorials and labs: the lecture group they belong to
    major: slot.major ?? null,               // tutorials and labs: the major the section is for (null: any)
    maxCapacity: slot.maxCapacity,
    remainingCapacity: slot.remainingCapacity,
  }));
  return sortCourseSlots(shown).sort((a, b) => String(a.courseCode).localeCompare(String(b.courseCode)));
}

// req 28 — the slots a template for this term, major and semester may use:
// slots of published offerings that list the major + semester in their eligible groups
export async function listAvailableSlots({ termId, major, semester, type }) {
  await getTermById(termId);
  const offerings = await findOfferings({ termId, status: 'published', major, semester });
  const offeringIds = new Set(offerings.map((offering) => String(offering._id)));
  const slots = await findSlots({ termId, type }, { publishedOnly: true });
  // Lectures are shared; a tutorial or lab section set aside for another major is not this major's to use
  const forThisMajor = (slot) => slot.type === 'Lecture' || !slot.major || slot.major === major;
  const usable = toTemplateSlots(slots.filter((slot) => offeringIds.has(String(slot.offering?._id)) && forThisMajor(slot)));

  // usedBy: the template that already contains the slot (null when it is free).
  // taken: another group of this major + semester already has it, so a new group is not offered it
  const usage = await findTemplateUsage(usable.map((slot) => slot.slotId));
  const usesOf = (slot) => usage.filter((use) => String(use.slotId) === String(slot.slotId));
  return usable.map((slot) => ({
    ...slot,
    usedBy: usesOf(slot)[0]?.label ?? null,
    taken: takenByTemplate(usesOf(slot), { major, semester }),
  }));
}

// Helper (reqs 28, 29): which lecture group or tutorial group each of these slots is already in,
// as [{ slotId, groupId, label }] (label e.g. "L1/T3 (CSEN semester 5)"). Free slots are left out.
async function findTemplateUsage(slotIds) {
  const [lectureLinks, tutorialLinks] = await Promise.all([
    LectureGroupSlot.find({ slotId: { $in: slotIds } }).lean(),
    TutorialGroupSlot.find({ slotId: { $in: slotIds } }).lean(),
  ]);
  const tutorialGroups = await TutorialGroup.find({ _id: { $in: tutorialLinks.map((link) => link.tutorialGroupId) } }).lean();
  const lectureGroups = await LectureGroup.find({
    _id: { $in: [...lectureLinks.map((link) => link.lectureGroupId), ...tutorialGroups.map((group) => group.lectureGroupId)] },
  }).lean();
  const lectureGroupById = new Map(lectureGroups.map((group) => [String(group._id), group]));
  const tutorialGroupById = new Map(tutorialGroups.map((group) => [String(group._id), group]));
  const scope = (lectureGroup) => `(${lectureGroup.major} semester ${lectureGroup.semester})`;

  return [
    ...lectureLinks.map((link) => {
      const lectureGroup = lectureGroupById.get(String(link.lectureGroupId));
      return { slotId: link.slotId, groupId: link.lectureGroupId, kind: 'lecture', major: lectureGroup.major, semester: lectureGroup.semester, label: `L${lectureGroup.lectureGroupNum} ${scope(lectureGroup)}` };
    }),
    ...tutorialLinks.map((link) => {
      const tutorialGroup = tutorialGroupById.get(String(link.tutorialGroupId));
      const lectureGroup = lectureGroupById.get(String(tutorialGroup.lectureGroupId));
      return {
        slotId: link.slotId,
        groupId: link.tutorialGroupId,
        kind: 'tutorial',
        major: lectureGroup.major,
        semester: lectureGroup.semester,
        label: `${groupLabel(lectureGroup.lectureGroupNum, tutorialGroup.tutorialNum)} ${scope(lectureGroup)}`,
      };
    }),
  ];
}

// Helper (reqs 28, 29): the majors keep their tutorial and lab sections apart. An offering open to
// CSEN and DMET has lectures both attend, but each tutorial or lab section belongs to the major
// whose tutorial group took it first: 409 when one of these slots is already in a tutorial group
// of another major. (Lectures are not checked: they are shared.)
async function assertSectionsOfMajor(slots, major) {
  const others = (await findTemplateUsage(slots.map((slot) => slot._id))).filter((use) => use.kind === 'tutorial' && use.major !== major);
  if (!others.length) return;
  const slotById = new Map(slots.map((slot) => [String(slot._id), slot]));
  const taken = [...new Map(others.map((use) => [String(use.slotId), use])).values()];
  throw new ConflictError(
    `${taken.map((use) => `${slotLabel(slotById.get(String(use.slotId)))} is a ${use.major} section (in ${use.label})`).join(', ')}. ` +
      `CSEN and DMET share lectures, not tutorial or lab sections: choose a section no ${taken[0].major} group uses`
  );
}

// Helper (req 28): loads the chosen slots from Team 3 and checks each may be used in a template
// for this group. allowedTypes: LECTURE_GROUP_TYPES or TUTORIAL_GROUP_TYPES
async function loadTemplateSlots(slotIds, group, allowedTypes) {
  // 1. every id must exist (findSlotsByIds leaves unknown ids out instead of failing)
  const slots = await findSlotsByIds(slotIds);
  const found = new Set(slots.map((slot) => String(slot._id)));
  const unknown = slotIds.filter((id) => !found.has(String(id)));
  if (unknown.length) throw new AppError(400, `Unknown slot(s): ${unknown.join(', ')}`);

  // 2. the right kind of slot for this level of the template
  if (!allOfType(slots, allowedTypes)) {
    throw new AppError(400, `Only ${allowedTypes.join(' and ')} slots can be added here`);
  }

  // 3. published offering, same term, open to this major + semester
  const blocked = slots
    .map((slot) => ({ slot, reason: templateBlocker(slot, group) }))
    .filter(({ reason }) => reason);
  if (blocked.length) {
    throw new AppError(400, blocked.map(({ slot, reason }) => `${slotLabel(slot)}: ${reason}`).join(', '));
  }

  // 4. one group per course per type
  const duplicates = duplicateGroups(slots);
  if (duplicates.length) {
    throw new AppError(400, duplicates
      .map(({ courseCode, type, groupNumbers }) => `${courseCode} has more than one ${type} group (${groupNumbers.join(', ')})`)
      .join(', '));
  }

  // 5. whole groups only: a group that meets twice a week needs both meetings
  const offeringIds = [...new Set(slots.map((slot) => String(slot.offering._id)))];
  const offeringSlots = (await Promise.all(offeringIds.map((offeringId) => findSlots({ offeringId })))).flat();
  const missing = missingMeetings(slots, offeringSlots);
  if (missing.length) {
    throw new AppError(400, `Every meeting of a group must be included; missing: ${missing.map(slotLabel).join(', ')}`);
  }

  return slots;
}

// Helper (req 28): 409 if any two slots of a template overlap
function assertNoClashes(slots) {
  const clashes = findClashes(slots);
  if (clashes.length) {
    throw new ConflictError(clashes.map(([a, b]) => `${slotLabel(a)} clashes with ${slotLabel(b)}`).join(', '));
  }
}

// Helper (reqs 28, 29): why tutorial and lab slots do not fit a lecture group's lectures.
// Returns messages, or [] when every course has its lecture in the group and it is the right one.
function lectureProblems(slots, lectureSlots) {
  const codeOf = new Map(slots.map((slot) => [String(slot.course._id), slot.course.code]));
  const coursesWithLectures = slots.filter((slot) => slot.course.lectureHours > 0).map((slot) => slot.course._id);
  const problems = [];
  const noLecture = missingLectures(slots, lectureSlots, coursesWithLectures);
  if (noLecture.length) {
    problems.push(`The lecture group has no lecture for: ${noLecture.map((id) => codeOf.get(id)).join(', ')}`);
  }
  for (const slot of wrongLectureGroup(slots, lectureSlots)) {
    problems.push(`${slotLabel(slot)} belongs to lecture group ${slot.lectureGroup} of ${slot.course.code}`);
  }
  return problems;
}

// req 28 — create a lecture group: the lecture slots shared by a major + semester in a term
export async function createLectureGroup(data, userId) {
  const { termId, major, semester, lectureGroupNum, slotIds } = data;

  // 1. the term must exist (404)
  await getTermById(termId);

  // 2. the group number must be free for this term, major and semester (409)
  if (await LectureGroup.exists({ termId, major, semester, lectureGroupNum })) {
    throw new ConflictError(`${major} semester ${semester} already has lecture group ${lectureGroupNum} in this term`);
  }

  // 3. the slots must be usable lectures (400) that do not overlap (409)
  const slots = await loadTemplateSlots(slotIds, { termId, major, semester }, LECTURE_GROUP_TYPES);
  assertNoClashes(slots);

  // 4. save the group and its slot links together: if one write fails, none is kept
  let lectureGroup;
  await mongoose.connection.transaction(async (session) => {
    [lectureGroup] = await LectureGroup.create(
      [{ termId, major, semester, lectureGroupNum, createdBy: userId, updatedBy: userId }],
      { session }
    );
    await LectureGroupSlot.insertMany(
      slots.map((slot) => ({ lectureGroupId: lectureGroup._id, slotId: slot._id })),
      { session }
    );
  });

  return {
    lectureGroupId: lectureGroup._id,
    termId: lectureGroup.termId,
    major: lectureGroup.major,
    semester: lectureGroup.semester,
    lectureGroupNum: lectureGroup.lectureGroupNum,
    slots: toTemplateSlots(slots),
  };
}

// req 28 — create a tutorial group under a lecture group: its tutorial and lab slots.
// Created as Draft; publishing it is part of updating a template (req 29)
export async function createTutorialGroup(data, userId) {
  const { lectureGroupId, tutorialNum, slotIds } = data;

  // 1. the parent lecture group must exist (404)
  const lectureGroup = await LectureGroup.findById(lectureGroupId).lean();
  if (!lectureGroup) throw new NotFoundError('Lecture group not found');

  // 2. the tutorial number must be free under it (409)
  if (await TutorialGroup.exists({ lectureGroupId, tutorialNum })) {
    throw new ConflictError(`Lecture group ${lectureGroup.lectureGroupNum} already has tutorial group ${tutorialNum}`);
  }

  // 3. the slots must be usable tutorials and labs for the parent's term, major and semester (400)
  const slots = await loadTemplateSlots(slotIds, lectureGroup, TUTORIAL_GROUP_TYPES);
  await assertSectionsOfMajor(slots, lectureGroup.major); // not a section of the other major (409)

  // 4. they must fit the parent's lectures: the course's lecture is in the parent group, and it
  //    is the lecture group Team 3 attached the tutorial or lab to (400)
  const lectureSlotIds = await LectureGroupSlot.distinct('slotId', { lectureGroupId });
  const lectureSlots = await findSlotsByIds(lectureSlotIds);
  const problems = lectureProblems(slots, lectureSlots);
  if (problems.length) throw new AppError(400, problems.join(', '));

  // 5. no overlap among the new slots or with the parent's lectures (409)
  assertNoClashes([...lectureSlots, ...slots]);

  // 6. save the group and its slot links together
  let tutorialGroup;
  await mongoose.connection.transaction(async (session) => {
    [tutorialGroup] = await TutorialGroup.create(
      [{ lectureGroupId, tutorialNum, createdBy: userId, updatedBy: userId }],
      { session }
    );
    await TutorialGroupSlot.insertMany(
      slots.map((slot) => ({ tutorialGroupId: tutorialGroup._id, slotId: slot._id })),
      { session }
    );
  });

  return {
    tutorialGroupId: tutorialGroup._id,
    lectureGroupId: tutorialGroup.lectureGroupId,
    group: groupLabel(lectureGroup.lectureGroupNum, tutorialGroup.tutorialNum),
    lectureGroupNum: lectureGroup.lectureGroupNum,
    tutorialNum: tutorialGroup.tutorialNum,
    status: tutorialGroup.status,
    slots: toTemplateSlots(slots),
  };
}

// ---------- Req 30: assign normal students to a standard schedule group ----------

// Helper (req 30): 409 if a published template can no longer be used as it is. Team 3's data may
// have changed since it was published (an offering unpublished, a meeting added, a time moved).
async function assertTemplateUsable(slots, lectureGroup, label) {
  const offeringIds = [...new Set(slots.map((slot) => String(slot.offering._id)))];
  const offeringSlots = (await Promise.all(offeringIds.map((offeringId) => findSlots({ offeringId })))).flat();

  const problems = [
    ...slots
      .map((slot) => ({ slot, reason: templateBlocker(slot, lectureGroup) }))
      .filter(({ reason }) => reason)
      .map(({ slot, reason }) => `${slotLabel(slot)}: ${reason}`),
    ...missingMeetings(slots, offeringSlots).map((slot) => `${slotLabel(slot)} is not in the template`),
    ...missingComponents(slots).map(({ courseCode, type }) => `${courseCode} has no ${type}`),
    ...findClashes(slots).map(([a, b]) => `${slotLabel(a)} clashes with ${slotLabel(b)}`),
  ];
  if (problems.length) {
    throw new ConflictError(`Template ${label} must be updated before students are assigned: ${problems.join(', ')}`);
  }
}

// req 30 — assign or reassign normal students to a tutorial group. Each student gets a Processed
// schedule copied from the group's published template, and a seat in every slot of it.
// All or nothing: if one student or one slot fails, nobody is assigned.
export async function assignStudents({ termId, tutorialGroupId, studentIds }, userId) {
  // 1. the group must exist (404)
  const tutorialGroup = await TutorialGroup.findById(tutorialGroupId).lean();
  if (!tutorialGroup) throw new NotFoundError('Tutorial group not found');
  const lectureGroup = await LectureGroup.findById(tutorialGroup.lectureGroupId).lean();
  const label = groupLabel(lectureGroup.lectureGroupNum, tutorialGroup.tutorialNum);

  // 2. it must be in this term (400) and published (409)
  if (String(lectureGroup.termId) !== String(termId)) {
    throw new AppError(400, `Group ${label} belongs to another term`);
  }
  if (tutorialGroup.status !== 'Published') {
    throw new ConflictError(`Group ${label} is still a draft; publish it before assigning students`);
  }

  // 3. the template: the parent's lectures + the group's tutorials and labs, still usable (409)
  const timetables = await loadTimetables([lectureGroup], [tutorialGroup]);
  const { slots } = timetables.find((timetable) => timetable.tutorialGroup);
  const slotIds = slots.map((slot) => String(slot._id));
  await assertTemplateUsable(slots, lectureGroup, label);

  // 4. every student must exist (400) and be an active normal student of the group's major
  //    and semester (400)
  const students = await findStudents({ _id: { $in: studentIds } });
  const found = new Set(students.map((student) => String(student._id)));
  const unknown = studentIds.filter((id) => !found.has(String(id)));
  if (unknown.length) throw new AppError(400, `Unknown student(s): ${unknown.join(', ')}`);

  const blocked = students
    .map((student) => ({ student, reason: assignBlocker(student, lectureGroup) }))
    .filter(({ reason }) => reason);
  if (blocked.length) {
    throw new AppError(400, blocked.map(({ student, reason }) => `${student.studentId} ${reason}`).join(', '));
  }

  // 5. their schedules this term, if any. An advising schedule is never overwritten (409)
  const existing = await Schedule.find({ student: { $in: studentIds }, termId }).lean();
  if (existing.some((schedule) => schedule.studentType !== 'normal')) {
    throw new ConflictError('A student already has an advising schedule this term');
  }
  const links = await ScheduleSlot.find({ scheduleId: { $in: existing.map((schedule) => schedule._id) } }).lean();

  // 6. per student: new, moving from another group, or already here; and which slots change.
  //    Groups under the same lecture group share their lectures, so those seats are kept.
  const plan = students.map((student) => {
    const schedule = existing.find((entry) => String(entry.student) === String(student._id));
    const current = links
      .filter((link) => schedule && String(link.scheduleId) === String(schedule._id))
      .map((link) => String(link.slotId));
    let outcome = 'assigned';
    if (schedule) outcome = String(schedule.tutorialGroupId) === String(tutorialGroupId) ? 'unchanged' : 'reassigned';
    return { student, schedule, outcome, ...diffIds(current, slotIds) };
  });

  // 7. every slot needs a free seat for each student who is new to it (409)
  const needed = new Map();
  for (const { added } of plan) {
    for (const slotId of added) needed.set(slotId, (needed.get(slotId) ?? 0) + 1);
  }
  const full = slots.filter((slot) => slot.remainingCapacity < (needed.get(String(slot._id)) ?? 0));
  if (full.length) {
    throw new ConflictError(`Not enough seats: ${full
      .map((slot) => `${slotLabel(slot)} has ${slot.remainingCapacity} left, ${needed.get(String(slot._id))} needed`)
      .join(', ')}`);
  }

  // 8. save every schedule, its slots and the seat counts together
  const now = new Date();
  await mongoose.connection.transaction(async (session) => {
    for (const { student, schedule, outcome, added, removed } of plan) {
      let scheduleId = schedule?._id;
      if (!schedule) {
        const [created] = await Schedule.create([{
          student: student._id,
          termId,
          studentType: 'normal',
          tutorialGroupId,
          status: 'Processed',
          version: 1,
          processedAt: now,
          createdBy: userId,
          updatedBy: userId,
        }], { session });
        scheduleId = created._id;
      } else if (outcome === 'reassigned') {
        await Schedule.updateOne(
          { _id: scheduleId },
          { tutorialGroupId, status: 'Processed', processedAt: now, updatedBy: userId, $inc: { version: 1 } },
          { session }
        );
      }

      if (removed.length) {
        await ScheduleSlot.deleteMany({ scheduleId, slotId: { $in: removed } }, { session });
        await releaseSeats(removed, { session });
      }
      if (added.length) {
        await ScheduleSlot.insertMany(added.map((slotId) => ({ scheduleId, slotId })), { session });
        await reserveSeats(added, { session });
      }
    }
  });

  // 9. tell each assigned or moved student their schedule is processed (req 117); unchanged ones
  //    already had it
  const idsWith = (outcome) => plan.filter((entry) => entry.outcome === outcome).map(({ student }) => student._id);
  await notifyStudents(idsWith('assigned'), 'schedule_processed', {
    title: 'Your schedule is ready',
    message: `You were assigned to group ${label}. Your weekly schedule is now available.`,
  });
  await notifyStudents(idsWith('reassigned'), 'schedule_processed', {
    title: 'Your group changed',
    message: `You were moved to group ${label}. Your weekly schedule was updated.`,
  });

  return {
    termId,
    tutorialGroupId,
    group: label,
    students: plan.map(({ student, outcome }) => ({
      userId: student._id,
      studentId: student.studentId,
      fullName: student.fullName,
      outcome, // assigned | reassigned | unchanged
    })),
  };
}

// ---------- Free time in templates (helps reqs 25 and 29) ----------

// The weekly timetable of every given lecture group (its lectures) and tutorial group (the
// parent's lectures + its own tutorials and labs), with all slots loaded from Team 3 in one go
async function loadTimetables(lectureGroups, tutorialGroups) {
  const [lectureLinks, tutorialLinks] = await Promise.all([
    LectureGroupSlot.find({ lectureGroupId: { $in: lectureGroups.map((group) => group._id) } }).lean(),
    TutorialGroupSlot.find({ tutorialGroupId: { $in: tutorialGroups.map((group) => group._id) } }).lean(),
  ]);
  const slotIds = [...new Set([...lectureLinks, ...tutorialLinks].map((link) => String(link.slotId)))];
  const slotById = new Map((await findSlotsByIds(slotIds)).map((slot) => [String(slot._id), slot]));
  const slotsOf = (links, key, id) => links
    .filter((link) => String(link[key]) === String(id))
    .map((link) => slotById.get(String(link.slotId)))
    .filter(Boolean);

  const lectureGroupById = new Map(lectureGroups.map((group) => [String(group._id), group]));
  return [
    ...lectureGroups.map((lectureGroup) => ({
      lectureGroup,
      tutorialGroup: null,
      label: `L${lectureGroup.lectureGroupNum}`,
      slots: slotsOf(lectureLinks, 'lectureGroupId', lectureGroup._id),
      ownSlots: slotsOf(lectureLinks, 'lectureGroupId', lectureGroup._id),
    })),
    ...tutorialGroups.map((tutorialGroup) => {
      const lectureGroup = lectureGroupById.get(String(tutorialGroup.lectureGroupId));
      return {
        lectureGroup,
        tutorialGroup,
        label: groupLabel(lectureGroup.lectureGroupNum, tutorialGroup.tutorialNum),
        slots: [
          ...slotsOf(lectureLinks, 'lectureGroupId', lectureGroup._id),
          ...slotsOf(tutorialLinks, 'tutorialGroupId', tutorialGroup._id),
        ],
        ownSlots: slotsOf(tutorialLinks, 'tutorialGroupId', tutorialGroup._id), // tutorials and labs only
      };
    }),
  ];
}

// The free periods of every lecture group and tutorial group in a term (optionally one major
// and/or semester). A tutorial group's free periods already exclude its parent's lectures.
export async function listGroupFreePeriods({ termId, major, semester }) {
  await getTermById(termId);
  const filter = { termId };
  if (major) filter.major = major;
  if (semester) filter.semester = semester;
  const lectureGroups = await LectureGroup.find(filter).sort({ major: 1, semester: 1, lectureGroupNum: 1 }).lean();
  const tutorialGroups = await TutorialGroup
    .find({ lectureGroupId: { $in: lectureGroups.map((group) => group._id) } })
    .sort({ tutorialNum: 1 })
    .lean();
  const timetables = await loadTimetables(lectureGroups, tutorialGroups);

  return {
    termId,
    lectureGroups: timetables.filter((timetable) => !timetable.tutorialGroup).map(({ lectureGroup, slots }) => ({
      lectureGroupId: lectureGroup._id,
      major: lectureGroup.major,
      semester: lectureGroup.semester,
      lectureGroupNum: lectureGroup.lectureGroupNum,
      freePeriods: freePeriods(slots),
      tutorialGroups: timetables
        .filter((timetable) => timetable.tutorialGroup && timetable.lectureGroup === lectureGroup)
        .map((timetable) => ({
          tutorialGroupId: timetable.tutorialGroup._id,
          group: timetable.label,
          tutorialNum: timetable.tutorialGroup.tutorialNum,
          status: timetable.tutorialGroup.status,
          freePeriods: freePeriods(timetable.slots),
        })),
    })),
  };
}

// Would moving this slot to newTime ({ day, startTime, endTime }, optional) clash inside any
// template that uses it, and which periods are free in all of those templates?
// Other modules can call this before changing a slot's time (req 25). It only looks at student
// timetables; room and instructor clashes are checked by the course offerings module.
export async function checkSlotMove(slotId, newTime) {
  const [slot] = await findSlotsByIds([slotId]);
  if (!slot) throw new NotFoundError('Slot not found');

  // the templates that contain the slot: directly, or through their parent lecture group
  const [lectureGroupIds, tutorialGroupIds] = await Promise.all([
    LectureGroupSlot.distinct('lectureGroupId', { slotId }),
    TutorialGroupSlot.distinct('tutorialGroupId', { slotId }),
  ]);
  const tutorialGroups = await TutorialGroup.find({
    $or: [{ _id: { $in: tutorialGroupIds } }, { lectureGroupId: { $in: lectureGroupIds } }],
  }).lean();
  const lectureGroups = await LectureGroup.find({
    _id: { $in: [...lectureGroupIds, ...tutorialGroups.map((group) => group.lectureGroupId)] },
  }).lean();
  const timetables = (await loadTimetables(lectureGroups, tutorialGroups))
    .map((timetable) => ({
      ...timetable,
      uses: timetable.slots.some((other) => String(other._id) === String(slotId)),
      // the slot's own current time does not count against it
      others: timetable.slots.filter((other) => String(other._id) !== String(slotId)),
    }))
    .filter((timetable) => timetable.uses);

  const clashes = newTime
    ? timetables
      .map((timetable) => ({ group: timetable.label, slots: toStudentSlots(clashesWith(newTime, timetable.others)) }))
      .filter((clash) => clash.slots.length > 0)
    : [];

  return {
    slot: toStudentSlots([slot])[0],
    usedBy: timetables.map((timetable) => timetable.label),
    requested: newTime ?? null,
    clashFree: newTime ? clashes.length === 0 : null,
    clashes,
    // free in every template that uses the slot; all periods when no template uses it
    freePeriods: timetables.length
      ? commonPeriods(timetables.map((timetable) => freePeriods(timetable.others)))
      : freePeriods([]),
  };
}

// ---------- Req 29: view and update standard schedule templates ----------

// req 29 — every template of a term (optionally one major and/or semester): each lecture group
// with its lecture slots, and its tutorial groups with their slots and how many students are in them
export async function listTemplates({ termId, major, semester }) {
  await getTermById(termId);
  const filter = { termId };
  if (major) filter.major = major;
  if (semester) filter.semester = semester;
  const lectureGroups = await LectureGroup.find(filter).sort({ major: 1, semester: 1, lectureGroupNum: 1 }).lean();
  const tutorialGroups = await TutorialGroup
    .find({ lectureGroupId: { $in: lectureGroups.map((group) => group._id) } })
    .sort({ tutorialNum: 1 })
    .lean();
  const timetables = await loadTimetables(lectureGroups, tutorialGroups);
  const counts = await Schedule.aggregate([
    { $match: { tutorialGroupId: { $in: tutorialGroups.map((group) => group._id) } } },
    { $group: { _id: '$tutorialGroupId', count: { $sum: 1 }, students: { $push: '$student' } } },
  ]);
  const studentCount = new Map(counts.map((row) => [String(row._id), row.count]));
  // Who is in each group (database ids), so Assign students can mark them
  const studentIds = new Map(counts.map((row) => [String(row._id), row.students.map(String)]));

  return {
    termId,
    lectureGroups: timetables.filter((timetable) => !timetable.tutorialGroup).map(({ lectureGroup, ownSlots }) => ({
      lectureGroupId: lectureGroup._id,
      major: lectureGroup.major,
      semester: lectureGroup.semester,
      lectureGroupNum: lectureGroup.lectureGroupNum,
      slots: toTemplateSlots(ownSlots),
      tutorialGroups: timetables
        .filter((timetable) => timetable.tutorialGroup && timetable.lectureGroup === lectureGroup)
        .map((timetable) => ({
          tutorialGroupId: timetable.tutorialGroup._id,
          group: timetable.label,
          tutorialNum: timetable.tutorialGroup.tutorialNum,
          status: timetable.tutorialGroup.status,
          studentCount: studentCount.get(String(timetable.tutorialGroup._id)) ?? 0,
          studentIds: studentIds.get(String(timetable.tutorialGroup._id)) ?? [],
          slots: toTemplateSlots(timetable.ownSlots),
        })),
    })),
  };
}

// Helper (req 29): 409 if a slot being added has fewer free seats than the students who need it
function assertSeatsFor(addedSlots, studentCount) {
  if (studentCount === 0) return;
  const short = addedSlots.filter((slot) => slot.remainingCapacity < studentCount);
  if (short.length) {
    throw new ConflictError(
      `Not enough seats for the ${studentCount} assigned student(s): ` +
      short.map((slot) => `${slotLabel(slot)} has ${slot.remainingCapacity} left`).join(', ')
    );
  }
}

// Helper (req 29): the schedules of the students in a template follow the template. Removed slots
// leave their schedules and give their seats back; added slots join them and take a seat each.
// Runs inside the caller's transaction, so a full slot undoes the whole update.
async function propagateSlotChange(scheduleIds, removedIds, addedIds, session) {
  if (scheduleIds.length === 0) return;

  if (removedIds.length) {
    const rows = await ScheduleSlot
      .find({ scheduleId: { $in: scheduleIds }, slotId: { $in: removedIds } })
      .session(session)
      .lean();
    await ScheduleSlot.deleteMany({ _id: { $in: rows.map((row) => row._id) } }, { session });
    await releaseSeats(rows.map((row) => row.slotId), { session });
  }

  if (addedIds.length) {
    const existing = await ScheduleSlot
      .find({ scheduleId: { $in: scheduleIds }, slotId: { $in: addedIds } })
      .session(session)
      .lean();
    const has = new Set(existing.map((row) => `${row.scheduleId}|${row.slotId}`));
    const rows = scheduleIds.flatMap((scheduleId) => addedIds
      .filter((slotId) => !has.has(`${scheduleId}|${slotId}`))
      .map((slotId) => ({ scheduleId, slotId })));
    if (rows.length) {
      await ScheduleSlot.insertMany(rows, { session });
      await reserveSeats(rows.map((row) => row.slotId), { session });
    }
  }
}

// req 29 — update a lecture group: its number and/or its lecture slots (slotIds replaces the list),
// and it can move to another term, major or semester (with its tutorial groups).
// A slot change reaches every student in the tutorial groups under it.
export async function updateLectureGroup(id, changes, userId) {
  const { lectureGroupNum, slotIds } = changes;

  // 1. the group must exist (404)
  const lectureGroup = await LectureGroup.findById(id);
  if (!lectureGroup) throw new NotFoundError('Lecture group not found');
  // where it will be: the new term, major and semester, or the ones it has
  const termId = changes.termId ?? String(lectureGroup.termId);
  const major = changes.major ?? lectureGroup.major;
  const semester = changes.semester ?? lectureGroup.semester;
  const moving = termId !== String(lectureGroup.termId) || major !== lectureGroup.major || semester !== lectureGroup.semester;
  const number = lectureGroupNum ?? lectureGroup.lectureGroupNum;

  const tutorialGroups = await TutorialGroup.find({ lectureGroupId: id }).lean();
  if (moving) {
    // 2. the new term must exist (404)
    await getTermById(termId);
    // 3. a group with students can't move: their schedules are for its term, and they are of its
    //    major and semester (409)
    const students = await Schedule.countDocuments({ tutorialGroupId: { $in: tutorialGroups.map((group) => group._id) } });
    if (students) {
      throw new ConflictError(`${students} student(s) are assigned to its tutorial groups, so it can't move to another term, major or semester; move them to another group first`);
    }
  }

  // 4. the number must be free where the group will be (409)
  if ((moving || number !== lectureGroup.lectureGroupNum)
    && await LectureGroup.exists({ _id: { $ne: id }, termId, major, semester, lectureGroupNum: number })) {
    throw new ConflictError(`${major} semester ${semester} already has lecture group ${number} in this term`);
  }

  const currentIds = await LectureGroupSlot.distinct('slotId', { lectureGroupId: id });
  let slots;
  let change = { added: [], removed: [] };
  let scheduleIds = [];

  if (slotIds || moving) {
    // 5. the lectures (the new ones, or the ones it has when it only moves) must be usable for where
    //    it will be (400) and must not overlap (409)
    slots = await loadTemplateSlots(slotIds ?? currentIds.map(String), { termId, major, semester }, LECTURE_GROUP_TYPES);
    assertNoClashes(slots);

    // 6. every tutorial group under it must still fit: the lectures, and when it moves, its own
    //    tutorials and labs must be usable for the new term, major and semester (400/409)
    const timetables = await loadTimetables([lectureGroup.toObject()], tutorialGroups);
    for (const timetable of timetables.filter((entry) => entry.tutorialGroup)) {
      if (moving) {
        try {
          const own = await loadTemplateSlots(timetable.ownSlots.map((slot) => String(slot._id)), { termId, major, semester }, TUTORIAL_GROUP_TYPES);
          await assertSectionsOfMajor(own, major);
        } catch (err) {
          throw new ConflictError(`Tutorial group ${timetable.label} would no longer fit: ${err.message}`);
        }
      }
      const problems = [
        ...lectureProblems(timetable.ownSlots, slots),
        ...findClashes([...slots, ...timetable.ownSlots]).map(([a, b]) => `${slotLabel(a)} clashes with ${slotLabel(b)}`),
      ];
      if (problems.length) {
        throw new ConflictError(`Tutorial group ${timetable.label} would no longer fit: ${problems.join(', ')}`);
      }
    }

    // 7. the students in those tutorial groups need a seat in every added lecture (409)
    if (slotIds) {
      change = diffIds(currentIds, slotIds);
      scheduleIds = await Schedule.distinct('_id', { tutorialGroupId: { $in: tutorialGroups.map((group) => group._id) } });
      assertSeatsFor(slots.filter((slot) => change.added.includes(String(slot._id))), scheduleIds.length);
    }
  } else {
    slots = await findSlotsByIds(currentIds);
  }

  // 8. save the group, its slot links and the students' schedules together
  await mongoose.connection.transaction(async (session) => {
    if (lectureGroupNum !== undefined) lectureGroup.lectureGroupNum = lectureGroupNum;
    lectureGroup.termId = termId;
    lectureGroup.major = major;
    lectureGroup.semester = semester;
    lectureGroup.updatedBy = userId;
    await lectureGroup.save({ session });
    if (slotIds) {
      await LectureGroupSlot.deleteMany({ lectureGroupId: id, slotId: { $in: change.removed } }, { session });
      await LectureGroupSlot.insertMany(change.added.map((slotId) => ({ lectureGroupId: id, slotId })), { session });
      await propagateSlotChange(scheduleIds, change.removed, change.added, session);
    }
  });

  return {
    lectureGroupId: lectureGroup._id,
    termId: lectureGroup.termId,
    major: lectureGroup.major,
    semester: lectureGroup.semester,
    lectureGroupNum: lectureGroup.lectureGroupNum,
    slots: toTemplateSlots(slots),
    studentsUpdated: change.added.length || change.removed.length ? scheduleIds.length : 0,
  };
}

// req 29 — update a tutorial group: its number, its tutorial and lab slots (slotIds replaces the
// list) and/or its status. A slot change reaches every student assigned to the group.
export async function updateTutorialGroup(id, changes, userId) {
  const { tutorialNum, slotIds, status } = changes;

  // 1. the group must exist (404)
  const tutorialGroup = await TutorialGroup.findById(id);
  if (!tutorialGroup) throw new NotFoundError('Tutorial group not found');
  const lectureGroup = await LectureGroup.findById(tutorialGroup.lectureGroupId).lean();

  // 2. a new number must be free under the same lecture group (409)
  if (tutorialNum !== undefined && tutorialNum !== tutorialGroup.tutorialNum
    && await TutorialGroup.exists({ lectureGroupId: lectureGroup._id, tutorialNum })) {
    throw new ConflictError(`Lecture group ${lectureGroup.lectureGroupNum} already has tutorial group ${tutorialNum}`);
  }

  const lectureSlots = await findSlotsByIds(await LectureGroupSlot.distinct('slotId', { lectureGroupId: lectureGroup._id }));
  const currentIds = await TutorialGroupSlot.distinct('slotId', { tutorialGroupId: id });
  const scheduleIds = await Schedule.distinct('_id', { tutorialGroupId: id });
  let slots;
  let change = { added: [], removed: [] };

  if (slotIds) {
    // 3. the new slots must be usable tutorials and labs (400) that fit the parent's lectures
    //    (400) and do not overlap them or each other (409)
    slots = await loadTemplateSlots(slotIds, lectureGroup, TUTORIAL_GROUP_TYPES);
    await assertSectionsOfMajor(slots, lectureGroup.major); // not a section of the other major (409)
    const problems = lectureProblems(slots, lectureSlots);
    if (problems.length) throw new AppError(400, problems.join(', '));
    assertNoClashes([...lectureSlots, ...slots]);

    // 4. the assigned students need a seat in every added slot (409)
    change = diffIds(currentIds, slotIds);
    assertSeatsFor(slots.filter((slot) => change.added.includes(String(slot._id))), scheduleIds.length);
  } else {
    slots = await findSlotsByIds(currentIds);
  }

  // 5. a published template must be complete: every course has all the parts it has hours for (400)
  const newStatus = status ?? tutorialGroup.status;
  if (newStatus === 'Published' && (slotIds || status)) {
    const missing = missingComponents([...lectureSlots, ...slots]);
    if (missing.length) {
      throw new AppError(400, `A published template needs every part of its courses; missing: ${
        missing.map(({ courseCode, type }) => `${courseCode} ${type}`).join(', ')}`);
    }
  }

  // 6. a group with students cannot go back to Draft (409)
  if (status === 'Draft' && tutorialGroup.status === 'Published' && scheduleIds.length) {
    throw new ConflictError(`${scheduleIds.length} student(s) are assigned to this group, so it cannot go back to Draft`);
  }

  // 7. save the group, its slot links and the students' schedules together
  await mongoose.connection.transaction(async (session) => {
    if (tutorialNum !== undefined) tutorialGroup.tutorialNum = tutorialNum;
    if (status !== undefined) tutorialGroup.status = status;
    tutorialGroup.updatedBy = userId;
    await tutorialGroup.save({ session });
    if (slotIds) {
      await TutorialGroupSlot.deleteMany({ tutorialGroupId: id, slotId: { $in: change.removed } }, { session });
      await TutorialGroupSlot.insertMany(change.added.map((slotId) => ({ tutorialGroupId: id, slotId })), { session });
      await propagateSlotChange(scheduleIds, change.removed, change.added, session);
    }
  });

  return {
    tutorialGroupId: tutorialGroup._id,
    lectureGroupId: tutorialGroup.lectureGroupId,
    group: groupLabel(lectureGroup.lectureGroupNum, tutorialGroup.tutorialNum),
    lectureGroupNum: lectureGroup.lectureGroupNum,
    tutorialNum: tutorialGroup.tutorialNum,
    status: tutorialGroup.status,
    slots: toTemplateSlots(slots),
    studentsUpdated: change.added.length || change.removed.length ? scheduleIds.length : 0,
  };
}

// reqs 28, 29 — remove a tutorial group from the templates. Refused while any student is assigned
// to it (409): their schedules were copied from it and still point to it. Team 3's slots are not
// touched; they only become free for another group again.
export async function deleteTutorialGroup(id) {
  const tutorialGroup = await TutorialGroup.findById(id).lean();
  if (!tutorialGroup) throw new NotFoundError('Tutorial group not found');
  const lectureGroup = await LectureGroup.findById(tutorialGroup.lectureGroupId).lean();
  const label = groupLabel(lectureGroup.lectureGroupNum, tutorialGroup.tutorialNum);

  const students = await Schedule.countDocuments({ tutorialGroupId: id });
  if (students) {
    throw new ConflictError(`${students} student(s) are assigned to ${label}; move them to another group first`);
  }

  await mongoose.connection.transaction(async (session) => {
    await TutorialGroupSlot.deleteMany({ tutorialGroupId: id }, { session });
    await TutorialGroup.deleteOne({ _id: id }, { session });
  });
  return { message: `Tutorial group ${label} removed` };
}

// reqs 28, 29 — remove a lecture group together with the tutorial groups under it. Refused while
// any student is assigned to one of those tutorial groups (409)
export async function deleteLectureGroup(id) {
  const lectureGroup = await LectureGroup.findById(id).lean();
  if (!lectureGroup) throw new NotFoundError('Lecture group not found');
  const tutorialGroups = await TutorialGroup.find({ lectureGroupId: id }).lean();
  const tutorialGroupIds = tutorialGroups.map((group) => group._id);

  const students = await Schedule.countDocuments({ tutorialGroupId: { $in: tutorialGroupIds } });
  if (students) {
    throw new ConflictError(
      `${students} student(s) are assigned to tutorial groups of lecture group ${lectureGroup.lectureGroupNum}; move them first`
    );
  }

  await mongoose.connection.transaction(async (session) => {
    await TutorialGroupSlot.deleteMany({ tutorialGroupId: { $in: tutorialGroupIds } }, { session });
    await TutorialGroup.deleteMany({ _id: { $in: tutorialGroupIds } }, { session });
    await LectureGroupSlot.deleteMany({ lectureGroupId: id }, { session });
    await LectureGroup.deleteOne({ _id: id }, { session });
  });
  return {
    message: `Lecture group ${lectureGroup.lectureGroupNum} removed`,
    removedTutorialGroups: tutorialGroups.length,
  };
}

// ---------- Req 49: download my processed schedule ----------

// req 49 — everything the schedule document shows. A schedule that is visible but not yet
// processed (an advising student's Ready for Student Review draft) cannot be downloaded (409)
export async function getMyProcessedSchedule(user, termId) {
  const schedule = await getScheduleView(user.id, termId, user);
  if (schedule.status !== 'Processed') {
    throw new ConflictError('Your schedule can be downloaded once it is processed');
  }

  const [student, term, registered] = await Promise.all([
    findUserById(user.id),
    getTermById(schedule.termId),
    getMyCourses(user, schedule.termId),
  ]);

  return {
    ...schedule,
    termName: term.name,
    student: {
      fullName: student.fullName,
      studentId: student.studentId,
      major: student.major,
      currentSemester: student.currentSemester,
    },
    courses: registered.courses,
    totalCreditHours: registered.totalCreditHours,
  };
}

// req 49 — writes the schedule as a PDF into stream (e.g. the Express response): the same weekly
// grid and facts the student sees and prints. Takes a schedule returned by
// getMyProcessedSchedule, so access is already checked
const SLOT_TONES = { Lecture: 'lecture', Tutorial: 'tutorial', Lab: 'lab' }; // the web grid's colours

export function writeSchedulePdf(schedule, stream) {
  const { student } = schedule;
  const grid = weekGrid(schedule.slots, GUC_PERIODS);
  const card = (slot) => ({
    title: slot.courseCode,
    name: slot.courseName,
    meta: [`${slot.type} ${slot.groupNumber}`, slot.room].filter(Boolean).join(' · '),
    tone: SLOT_TONES[slot.type] ?? 'neutral',
  });

  renderWeekPdf(stream, {
    title: 'Weekly Schedule',
    subtitle: schedule.termName,
    details: [
      ['Name', student.fullName],
      ['Student ID', student.studentId],
      ['Major', student.major],
      ['Semester', String(student.currentSemester)],
    ],
    facts: [
      ['Group', schedule.group ?? '-'],
      ['Status', schedule.status],
      ['Days off', schedule.daysOff.map(dayName).join(', ') || 'None'],
      ['Classes a week', String(schedule.slots.length)],
      ['Total credit hours', String(schedule.totalCreditHours)],
    ],
    columns: grid.columns,
    rows: grid.rows.map((row) => ({ label: row.label, emptyText: 'Day off', cells: row.cells.map((cell) => cell.map(card)) })),
    notes: {
      heading: 'Other times',
      lines: grid.otherSlots.map(
        (slot) => `${dayName(slot.day)} ${slot.startTime}-${slot.endTime}: ${slot.courseCode} ${slot.courseName}, ${slot.type} ${slot.groupNumber}${slot.room ? `, ${slot.room}` : ''}`
      ),
    },
    legend: [
      { tone: 'lecture', label: 'Lecture' },
      { tone: 'tutorial', label: 'Tutorial' },
      { tone: 'lab', label: 'Lab' },
    ],
  });

  
}
// ---------- Req 81: process an advising schedule ----------
// The facts owned by other teams, read through their services.

// Team 2 (extra-hours): does this student have a request in this term with these filters?
// listRequests searches by university ID (a partial match), so the rows are narrowed to this exact
// student. TODO (Team 2): swap for a dedicated check (e.g. hasPendingExtraHours) if they add one.
async function hasExtraHoursRequest(student, termId, filters) {
  if (!student?.studentId) return false;
  const { rows } = await listExtraHoursRequests({ studentId: student.studentId, termId, limit: 100, ...filters });
  return rows.some((row) => String(row.student?.id) === String(student._id));
}

// still waiting for the Coordinator's decision (Team 2, req 87)
const hasUnresolvedExtraHours = (student, termId) =>
  hasExtraHoursRequest(student, termId, { decision: 'Pending' });

// approved, but the student has not chosen how to pay yet (Team 1, req 90). 'none' = not set
const hasUnresolvedPaymentChoice = (student, termId) =>
  hasExtraHoursRequest(student, termId, { decision: 'Approved', settlementOption: 'none' });

// a mandatory-course removal request still waiting for approval (Team 5)
async function hasPendingRemoval(studentId) {
  const pending = await findStudentsWithPendingRemoval([studentId]);
  return pending.has(String(studentId));
}

// req 81 — an Advisor or Coordinator processes (finalizes) an advising schedule.
// staff is the logged-in user ({ id, name, email, role }), also needed for the history entry.
export async function processSchedule(scheduleId, staff) {
  // 1. the schedule (404)
  const schedule = await Schedule.findById(scheduleId).lean();
  if (!schedule) throw new NotFoundError('Schedule not found');

  // 1b. the advising deadline of the schedule's term applies to staff too (Team 3's check, 403
  //     once it has passed): affected actions are blocked after their deadline (reqs 16-17)
  await assertBeforeDeadline(schedule.termId, 'advising');

  // 2. the facts the rule needs: our slot changes, Team 2's extra hours, Team 5's removals
  const student = await findUserById(schedule.student);
  const [pendingSlotChanges, unresolvedExtraHours, unresolvedPaymentChoice, pendingRemoval] = await Promise.all([
    countPendingSlotChanges(schedule._id),
    hasUnresolvedExtraHours(student, schedule.termId),
    hasUnresolvedPaymentChoice(student, schedule.termId),
    hasPendingRemoval(schedule.student),
  ]);
  const facts = { pendingSlotChanges, unresolvedExtraHours, unresolvedPaymentChoice, pendingRemoval };

  // 3. anything stopping it (409 with every reason)
  const reasons = processBlockers(schedule, facts);
  if (reasons.length) throw new ConflictError(reasons.join(', '));

  // 4. save only if it is still Ready for Student Review at this moment, so two clicks (or a
  //    change made in between) can't both pass; $inc counts versions on the database side
  const { modifiedCount } = await Schedule.updateOne(
    { _id: schedule._id, status: 'Ready for Student Review' },
    { status: 'Processed', processedAt: new Date(), updatedBy: staff.id, $inc: { version: 1 } }
  );
  if (!modifiedCount) throw new ConflictError('The schedule was changed meanwhile; reload it and try again');

  // 5. history entry (Team 2, req 123) with the new version, then tell the student
  await logScheduleAction({ ...schedule, version: (schedule.version ?? 0) + 1 }, 'processed', staff);
  // (req 117: notifyStudent logs a failure instead of failing the saved action)
  await notifyStudent(schedule.student, 'schedule_processed', {
    title: 'Your schedule is final',
    message: 'Your advisor processed your schedule. You can now view and download it.',
  });

  // 6. the processed schedule, in the same shape as req 31's view
  return getScheduleView(schedule.student, schedule.termId, staff);
}

// ---------- Req 82: reopen a processed advising schedule ----------

// req 82 — an Advisor or Coordinator reopens a Processed advising schedule, with a reason.
// The spec: reopening returns it to Draft, so it is hidden from the student again (canViewSchedule)
// until it is completed, validated and marked Ready for Student Review (req 80). reopenReason and
// reopenedAt record that it was reopened. version stays the same: only processing makes a new final
// version (req 81).
export async function reopenSchedule(scheduleId, reason, staff) {
  // 1. the schedule (404)
  const schedule = await Schedule.findById(scheduleId).lean();
  if (!schedule) throw new NotFoundError('Schedule not found');

  // 1b. not after the advising deadline of its term (403), the same as processing
  await assertBeforeDeadline(schedule.termId, 'advising');

  // 2. only a Processed advising schedule (409)
  const reasons = reopenBlockers(schedule);
  if (reasons.length) throw new ConflictError(reasons.join(', '));

  // 3. save only if it is still Processed at this moment (two clicks can't both pass)
  const now = new Date();
  const { modifiedCount } = await Schedule.updateOne(
    { _id: schedule._id, status: 'Processed' },
    { status: 'Draft', reopenReason: reason, reopenedAt: now, updatedBy: staff.id }
  );
  if (!modifiedCount) throw new ConflictError('The schedule was changed meanwhile; reload it and try again');

  // 4. history entry with the reason (Team 2, req 123), then tell the student
  await logScheduleAction(schedule, 'reopened', staff, reason);
  await notifyStudent(schedule.student, 'schedule_reopened', {
    title: 'Your schedule was reopened',
    message: 'Your advisor reopened your schedule to make changes. You will see it again once it is ready for your review.',
  });

  // 5. the reopened schedule (req 31's view) with the reason
  const view = await getScheduleView(schedule.student, schedule.termId, staff);
  return { ...view, reopenReason: reason, reopenedAt: now };
}

// ---------- Used by the advisingSchedules module (req 62) ----------

// The student's schedule in a term, or null (one schedule per student per term)
export async function findStudentSchedule(studentId, termId) {
  return Schedule.findOne({ student: studentId, termId }).lean();
}

// A new, empty Draft schedule for an advising student
export async function createDraftSchedule(studentId, termId, userId) {
  const schedule = await Schedule.create({
    student: studentId, termId, studentType: 'advising', status: 'Draft',
    createdBy: userId, updatedBy: userId,
  });
  return schedule.toObject();
}

// Records who changed the schedule last (updatedAt is set with it), e.g. a course added (req 71)
export async function touchSchedule(scheduleId, userId) {
  await Schedule.updateOne({ _id: scheduleId }, { $set: { updatedBy: userId } });
}

// req 80 — mark an advising schedule Ready for Student Review, only if it is still in one of
// fromStatuses at this moment (so two clicks, or a change made in between, can't both pass).
// The version does not change here (it goes up at processing, req 81). Returns false when the
// schedule was changed meanwhile.
export async function markScheduleReady(scheduleId, fromStatuses, userId) {
  const { modifiedCount } = await Schedule.updateOne(
    { _id: scheduleId, status: { $in: fromStatuses } },
    { $set: { status: 'Ready for Student Review', updatedBy: userId } }
  );
  return modifiedCount === 1;
}

// A schedule's slots, with its weekly calendar and days off
export async function getScheduleWeek(scheduleId) {
  const slots = await loadScheduleSlots(scheduleId);
  return { slots, week: buildWeek(slots), daysOff: daysOff(slots) };
}

// req 76 (called by Team 3's assign endpoint, eligible-courses module) — adds slots to a student's
// schedule. Runs inside the caller's transaction (pass its session), which also takes the seats with
// Team 3's reserveSeats, so the rows and the seats are saved together or not at all. Only the
// schedule's slot rows are written; the checks (status, overlaps, seats) are done by the caller.
export async function addSlotsToSchedule(scheduleId, slotIds, { session } = {}) {
  await ScheduleSlot.insertMany(slotIds.map((slotId) => ({ scheduleId, slotId })), { session });
}

// req 77 (called by Team 3's change endpoint, eligible-courses module; later also by req 48) —
// swaps slots in a student's schedule: removes removeIds and adds addIds. Runs inside the caller's
// transaction (pass its session), which also gives back and takes the seats with Team 3's
// releaseSeats / reserveSeats. If a slot to remove is no longer there (changed meanwhile), it throws
// and the caller's transaction is undone. Only the schedule's slot rows are written.
export async function replaceScheduleSlots(scheduleId, removeIds, addIds, { session } = {}) {
  const { deletedCount } = await ScheduleSlot.deleteMany({ scheduleId, slotId: { $in: removeIds } }, { session });
  if (deletedCount !== removeIds.length) {
    throw new ConflictError('The schedule was changed meanwhile; reload it and try again');
  }
  await ScheduleSlot.insertMany(addIds.map((slotId) => ({ scheduleId, slotId })), { session });
}
