// Service: loads the data, applies the rules, throws errors (req 70: eligible courses).
// This module stores nothing (eligibility is always computed, never stored), so it has no model:
// it reads other modules only through their services (guide convention 2).
import { findStudentByStudentId } from '../users/users.service.js';
import { getTermById } from '../academicTerms/academicTerms.service.js';
import { findCurriculum, getCourseOutcomes } from '../academic-records/academic-records.service.js';
import { getMandatoryCandidates } from '../advising/advising.service.js';
import { findOfferings } from '../courseOfferings/courseOfferings.service.js';
import { canPlanForStudent, isPlannableStudent, completedCodes, listEligibleCourses } from './eligible-courses.rules.js';
import { ForbiddenError, NotFoundError } from '../../core/errors/AppError.js';
// Req 75 (a chosen course's slots): the course (Team 3), its slots (Team 3) and the student's
// schedule for the term (Team 4), each through its owner's service
import { getCourseByCode } from '../courses/courses.service.js';
import { findSlots } from '../courseOfferings/courseOfferings.service.js';
import { getScheduleView } from '../schedules/schedules.service.js';
import { buildCourseSlots } from './eligible-courses.rules.js';
import { courseSlotsQuerySchema } from './eligible-courses.validation.js';
// Req 76 (assign a course's slots): the seats (Team 3) and the schedule's slot rows (Team 4) are
// saved in one transaction, each through its owner's service
import mongoose from 'mongoose';
import { findSlotsByIds, reserveSeats } from '../courseOfferings/courseOfferings.service.js';
import { addSlotsToSchedule } from '../schedules/schedules.service.js';
import { checkAssignment, ASSIGNABLE_SCHEDULE_STATUSES } from './eligible-courses.rules.js';
import { AppError, ConflictError } from '../../core/errors/AppError.js';
// Req 77 (change a student's slots): seats given back (Team 3) and the rows swapped (Team 4)
import { releaseSeats } from '../courseOfferings/courseOfferings.service.js';
import { replaceScheduleSlots } from '../schedules/schedules.service.js';
import { checkChange } from './eligible-courses.rules.js';
// Req 78 (remove a student's slots)
import { checkRemoval } from './eligible-courses.rules.js';
// Req 79 (a draft schedule's validation issues): the allowance rule (Team 5) and the courses'
// prerequisites (Team 3's catalogue)
import { calcAllowance } from '../advising/advising.rules.js';
import { getCoursesByIds } from '../courses/courses.service.js';
import { validateSchedule } from './eligible-courses.rules.js';

// Req 70: the other courses (besides req 61's mandatory candidates) an advising student may take
// in a term. user: the logged-in Advisor (only the student's own) or Coordinator.
export async function getEligibleCourses(user, studentId, termId) {
  // 1. An active advising student (404), the user may plan for them (403), and the term (404)
  const student = await findStudentByStudentId(studentId);
  if (!isPlannableStudent(student)) throw new NotFoundError('Advising student not found');
  if (!canPlanForStudent(user, student)) {
    throw new ForbiddenError(`${student.fullName} is not one of your advising students`);
  }
  const term = await getTermById(termId);

  // 2. Transcript outcomes and the major's catalogue (Team 5), req 61's mandatory candidates
  //    (Team 5), and the term's published offerings (Team 3), all at once
  const [outcomes, curriculum, mandatoryCandidates, offerings] = await Promise.all([
    getCourseOutcomes(student._id),
    findCurriculum(student.major),
    getMandatoryCandidates(student.studentId),
    findOfferings({ termId: term._id, status: 'published' }),
  ]);

  // 3. The published offerings of each course
  const offeringsByCode = {};
  for (const offering of offerings) {
    (offeringsByCode[offering.course.code] ??= []).push({
      offeringId: offering._id,
      eligibleGroups: offering.eligibleGroups.map(({ major, semester }) => ({ major, semester })),
    });
  }

  // 4. The rules decide
  const { courses, excluded } = listEligibleCourses({
    curriculum,
    passedCodes: completedCodes(outcomes.attemptedCodes, outcomes.failed),
    mandatoryCodes: mandatoryCandidates.map((candidate) => candidate.courseCode),
    currentCodes: outcomes.currentCodes,
    termSeason: term.season,
    offeringsByCode,
    currentSemester: student.currentSemester,
  });

  return {
    student: {
      studentId: student.studentId,
      fullName: student.fullName,
      major: student.major,
      currentSemester: student.currentSemester,
    },
    term: { _id: term._id, name: term.name, season: term.season },
    courses,
    excluded,
  };
}

// Req 75: a chosen course's lecture, tutorial and lab slots in a term, with their remaining capacity,
// for the student's own Advisor or a Coordinator building the student's schedule. Full slots are kept
// (marked full); other majors' tutorial and lab sections are left out; each slot says whether it is
// already in the student's schedule for the term and what it overlaps there. Nothing is saved.
export async function getCourseSlots(user, studentId, { termId, courseCode }) {
  // Express 5 doesn't keep the validated query, so the course code is tidied here ("csen501" -> "CSEN 501")
  const code = courseSlotsQuerySchema.extract('courseCode').validate(courseCode).value;

  // 1. The student (404), who may plan for them (403), the term and the course (404)
  const student = await findStudentByStudentId(studentId);
  if (!isPlannableStudent(student)) throw new NotFoundError('Advising student not found');
  if (!canPlanForStudent(user, student)) {
    throw new ForbiddenError(`${student.fullName} is not one of your advising students`);
  }
  const term = await getTermById(termId);
  const course = await getCourseByCode(code);

  // 2. The course's slots in published offerings of the term (with remainingCapacity), and the
  //    student's schedule for the term if there is one yet (no schedule = nothing to clash with)
  const [slots, scheduleSlots] = await Promise.all([
    findSlots({ termId: term._id, courseId: course._id }, { publishedOnly: true }),
    getScheduleView(student._id, term._id, user).then((view) => view.slots).catch((err) => {
      if (err instanceof NotFoundError) return [];
      throw err;
    }),
  ]);

  // 3. The rules shape it: lecture groups with their tutorials and labs, the student's major only
  const offerings = buildCourseSlots({ slots, major: student.major, scheduleSlots });
  return {
    // id: the database id, for routes that take it (e.g. Team 4's req 62 open-draft route)
    student: { id: student._id, studentId: student.studentId, fullName: student.fullName, major: student.major },
    term: { _id: term._id, name: term.name, season: term.season },
    course: {
      code: course.code,
      name: course.name,
      creditHours: course.creditHours,
      lectureHours: course.lectureHours,
      tutorialHours: course.tutorialHours,
      labHours: course.labHours,
    },
    offerings,
    ...(offerings.length ? {} : { message: `${course.code} has no published offering in ${term.name}` }),
  };
}

// Req 76: assign a student's lecture, tutorial and lab slots for one course to their Draft (or
// Reopened) schedule for the term. data is the validated body: { termId, courseCode, slotIds }.
// No overlaps are allowed, and the seats are taken atomically: each one only if a seat is still
// free, all in one transaction with the schedule rows, so two users can never take the same last
// seat and nothing is half saved. Partial assignments are allowed (missing parts: req 79).
export async function assignCourseSlots(user, studentId, { termId, courseCode, slotIds }) {
  // 1. The student (404), who may plan for them (403), the term and the course (404)
  const student = await findStudentByStudentId(studentId);
  if (!isPlannableStudent(student)) throw new NotFoundError('Advising student not found');
  if (!canPlanForStudent(user, student)) {
    throw new ForbiddenError(`${student.fullName} is not one of your advising students`);
  }
  const term = await getTermById(termId);
  const course = await getCourseByCode(courseCode);

  // 2. The student's schedule for the term (Team 4): it must exist (req 62 opens it) and still be
  //    open for changes (404 / 409)
  const schedule = await getScheduleView(student._id, term._id, user).catch((err) => {
    if (err instanceof NotFoundError) {
      throw new NotFoundError(`${student.fullName} has no schedule in ${term.name} yet: open the draft first`);
    }
    throw err;
  });
  if (!ASSIGNABLE_SCHEDULE_STATUSES.includes(schedule.status)) {
    throw new ConflictError(`${student.fullName}'s schedule for ${term.name} is ${schedule.status}; only a Draft or Reopened schedule can be changed`);
  }

  // 3. The chosen slots (Team 3) and the rules: 400 for wrong slots, 409 if the course is already
  //    assigned or a slot overlaps
  const slots = await findSlotsByIds(slotIds);
  const { problems, alreadyAssigned, clashes, warnings } = checkAssignment({
    course, termId: term._id, major: student.major, requestedIds: slotIds, slots, scheduleSlots: schedule.slots,
  });
  if (problems.length) throw new AppError(400, problems.join(', '));
  if (alreadyAssigned) {
    throw new ConflictError(
      `${course.code} is already assigned in this schedule. To reassign it, change its slots or remove them first`
    );
  }
  if (clashes.length) throw new ConflictError(`Overlapping slots: ${clashes.join(', ')}`);

  // 4. Save atomically: the schedule rows (Team 4) and one seat in each slot (Team 3). reserveSeats
  //    only takes a seat while one is free; if any slot is full (e.g. someone just took the last
  //    seat), it throws 409 and the whole transaction, rows included, is undone.
  await mongoose.connection.transaction(async (session) => {
    await addSlotsToSchedule(schedule.scheduleId, slotIds, { session });
    await reserveSeats(slotIds, { session });
  });

  // 5. The updated schedule, and the assigned slots with their new remaining capacity
  const [updated, assigned] = await Promise.all([
    getScheduleView(student._id, term._id, user),
    findSlotsByIds(slotIds),
  ]);
  return {
    message: `Assigned ${assigned.length} slot(s) of ${course.code} to ${student.fullName}`,
    schedule: updated,
    assigned: assigned.map((slot) => ({
      slotId: slot._id,
      type: slot.type,
      groupNumber: slot.groupNumber,
      day: slot.day,
      startTime: slot.startTime,
      endTime: slot.endTime,
      room: slot.room,
      maxCapacity: slot.maxCapacity,
      remainingCapacity: slot.remainingCapacity,
    })),
    warnings,
  };
}

// Req 77: change a student's assigned slots of one course: give up fromSlotIds and take toSlotIds
// (same course, any type), in their Draft or Reopened schedule. No overlaps; the seats move
// atomically: in one transaction the old seats are given back and each new seat is taken only if
// one is still free, so two users can never take the same last seat and a failed change leaves the
// student in their old slots.
// allowedStatuses: req 48 (approving a slot-change request) will call this for a schedule that is
// Ready for Student Review; the endpoint keeps the default.
export async function changeCourseSlots(
  user,
  studentId,
  { termId, courseCode, fromSlotIds, toSlotIds },
  { allowedStatuses = ASSIGNABLE_SCHEDULE_STATUSES } = {}
) {
  // 1. The student (404), who may plan for them (403), the term and the course (404)
  const student = await findStudentByStudentId(studentId);
  if (!isPlannableStudent(student)) throw new NotFoundError('Advising student not found');
  if (!canPlanForStudent(user, student)) {
    throw new ForbiddenError(`${student.fullName} is not one of your advising students`);
  }
  const term = await getTermById(termId);
  const course = await getCourseByCode(courseCode);

  // 2. The student's schedule for the term (Team 4): it must exist and be open for changes (404 / 409)
  const schedule = await getScheduleView(student._id, term._id, user).catch((err) => {
    if (err instanceof NotFoundError) {
      throw new NotFoundError(`${student.fullName} has no schedule in ${term.name} yet: open the draft first`);
    }
    throw err;
  });
  if (!allowedStatuses.includes(schedule.status)) {
    throw new ConflictError(
      `${student.fullName}'s schedule for ${term.name} is ${schedule.status}; only a ${allowedStatuses.join(' or ')} schedule can be changed here`
    );
  }

  // 3. This course's slots in the schedule now and the new slots, in full (Team 3), then the rules:
  //    400 for wrong slots or two groups of one type afterwards, 409 for overlaps
  const courseSlotIds = schedule.slots.filter((s) => s.courseCode === course.code).map((s) => s.slotId);
  const [courseSlots, toSlots] = await Promise.all([findSlotsByIds(courseSlotIds), findSlotsByIds(toSlotIds)]);
  const { problems, clashes, warnings } = checkChange({
    course, termId: term._id, major: student.major, fromIds: fromSlotIds, toIds: toSlotIds,
    courseSlots, toSlots, scheduleSlots: schedule.slots,
  });
  if (problems.length) throw new AppError(400, problems.join(', '));
  if (clashes.length) throw new ConflictError(`Overlapping slots: ${clashes.join(', ')}`);

  // 4. Save atomically: swap the rows (Team 4), give the old seats back and take the new ones
  //    (Team 3). A full new slot throws 409 and undoes everything, rows and seats.
  await mongoose.connection.transaction(async (session) => {
    await replaceScheduleSlots(schedule.scheduleId, fromSlotIds, toSlotIds, { session });
    await releaseSeats(fromSlotIds, { session });
    await reserveSeats(toSlotIds, { session });
  });

  // 5. The updated schedule, and both sides with their new remaining capacity
  const [updated, removed, added] = await Promise.all([
    getScheduleView(student._id, term._id, user),
    findSlotsByIds(fromSlotIds),
    findSlotsByIds(toSlotIds),
  ]);
  const view = (slot) => ({
    slotId: slot._id, type: slot.type, groupNumber: slot.groupNumber, day: slot.day, startTime: slot.startTime,
    endTime: slot.endTime, room: slot.room, maxCapacity: slot.maxCapacity, remainingCapacity: slot.remainingCapacity,
  });
  return {
    message: `Changed ${course.code} for ${student.fullName}: ${removed.length} slot(s) given up, ${added.length} taken`,
    schedule: updated,
    removed: removed.map(view),
    added: added.map(view),
    warnings,
  };
}

// Req 78: remove a student's assigned slots of one course from their Draft or Reopened schedule:
// the slots in slotIds, or every slot of the course when slotIds is left out (Team 4's req 72:
// "removing a course releases its seats"). In one transaction the rows are removed and the seats
// given back (never below 0); if two users remove the same slot at once, only the first goes
// through, so a seat is never given back twice.
// allowedStatuses: other callers (e.g. Team 4) may allow more statuses; the endpoint keeps the default.
export async function removeCourseSlots(
  user,
  studentId,
  { termId, courseCode, slotIds },
  { allowedStatuses = ASSIGNABLE_SCHEDULE_STATUSES } = {}
) {
  // 1. The student (404), who may plan for them (403), the term and the course (404)
  const student = await findStudentByStudentId(studentId);
  if (!isPlannableStudent(student)) throw new NotFoundError('Advising student not found');
  if (!canPlanForStudent(user, student)) {
    throw new ForbiddenError(`${student.fullName} is not one of your advising students`);
  }
  const term = await getTermById(termId);
  const course = await getCourseByCode(courseCode);

  // 2. The student's schedule for the term (Team 4): it must exist and be open for changes (404 / 409)
  const schedule = await getScheduleView(student._id, term._id, user).catch((err) => {
    if (err instanceof NotFoundError) throw new NotFoundError(`${student.fullName} has no schedule in ${term.name}`);
    throw err;
  });
  if (!allowedStatuses.includes(schedule.status)) {
    throw new ConflictError(
      `${student.fullName}'s schedule for ${term.name} is ${schedule.status}; only a ${allowedStatuses.join(' or ')} schedule can be changed here`
    );
  }

  // 3. This course's slots in the schedule (Team 3), then the rules (400)
  const courseSlotIds = schedule.slots.filter((s) => s.courseCode === course.code).map((s) => s.slotId);
  const courseSlots = await findSlotsByIds(courseSlotIds);
  const { problems, removeIds, warnings } = checkRemoval({ course, slotIds, courseSlots });
  if (problems.length) throw new AppError(400, problems.join(', '));

  // 4. Remove the rows (Team 4; throws 409 if one is already gone, e.g. removed meanwhile by
  //    someone else) and give the seats back (Team 3), together
  await mongoose.connection.transaction(async (session) => {
    await replaceScheduleSlots(schedule.scheduleId, removeIds, [], { session });
    await releaseSeats(removeIds, { session });
  });

  // 5. The updated schedule and the removed slots with their new remaining capacity
  const [updated, removed] = await Promise.all([
    getScheduleView(student._id, term._id, user),
    findSlotsByIds(removeIds),
  ]);
  return {
    message: `Removed ${removed.length} slot(s) of ${course.code} from ${student.fullName}'s schedule`,
    schedule: updated,
    removed: removed.map((slot) => ({
      slotId: slot._id, type: slot.type, groupNumber: slot.groupNumber, day: slot.day, startTime: slot.startTime,
      endTime: slot.endTime, room: slot.room, maxCapacity: slot.maxCapacity, remainingCapacity: slot.remainingCapacity,
    })),
    warnings,
  };
}

// --- Req 79: every validation issue in an advising student's draft schedule ---

// TODO (Team 2, extra-hours): the credit hours of this student's approved extra-hours request for
// the term. 0 until their module is merged.
async function getApprovedExtraHours(studentObjectId, termId) {
  return 0;
}

// TODO (Team 5, mandatory-removals): codes of mandatory courses whose removal was approved for the
// term, so they are not reported as missing. None until their module is merged.
async function getApprovedRemovalCodes(studentObjectId, termId) {
  return [];
}

// Each course's prerequisite codes: { 'CSEN 401': ['CSEN 301'] }. Two catalogue lookups: the
// schedule's courses, then their prerequisites (deleted prerequisites still count, by their code).
async function loadPrerequisites(courseIds) {
  const courses = await getCoursesByIds(courseIds);
  const prerequisiteIds = [...new Set(courses.flatMap((c) => c.prerequisites.map(String)))];
  const prerequisites = prerequisiteIds.length ? await getCoursesByIds(prerequisiteIds) : [];
  const codeOf = new Map(prerequisites.map((p) => [String(p._id), p.code]));
  return Object.fromEntries(
    courses.map((c) => [c.code, c.prerequisites.map((id) => codeOf.get(String(id))).filter(Boolean)])
  );
}

// Req 79: every issue in an advising student's schedule for a term, for the student's own Advisor or
// a Coordinator, before it is marked Ready for Student Review (req 80) and processed (req 81):
// missing mandatory courses, missing lecture/tutorial/lab slots, prerequisites, unpublished offerings,
// clashes, capacity and credit hours. Read-only: works in any status, nothing is saved.
export async function getScheduleValidation(user, studentId, termId) {
  // 1. The student (404), who may plan for them (403) and the term (404)
  const student = await findStudentByStudentId(studentId);
  if (!isPlannableStudent(student)) throw new NotFoundError('Advising student not found');
  if (!canPlanForStudent(user, student)) {
    throw new ForbiddenError(`${student.fullName} is not one of your advising students`);
  }
  const term = await getTermById(termId);

  // 2. The student's schedule for the term (Team 4): it must exist (404)
  const schedule = await getScheduleView(student._id, term._id, user).catch((err) => {
    if (err instanceof NotFoundError) {
      throw new NotFoundError(`${student.fullName} has no schedule in ${term.name} yet: open the draft first`);
    }
    throw err;
  });

  // 3. Its slots in full (Team 3), the transcript and mandatory courses (Team 5), and the
  //    approved extra hours and removals (Teams 2 and 5) — all at once
  const [slots, outcomes, mandatoryCandidates, approvedExtraHours, exemptCodes] = await Promise.all([
    findSlotsByIds(schedule.slots.map((s) => s.slotId)),
    getCourseOutcomes(student._id),
    getMandatoryCandidates(student.studentId),
    getApprovedExtraHours(student._id, term._id),
    getApprovedRemovalCodes(student._id, term._id),
  ]);
  const courseIds = [...new Set(slots.map((s) => String(s.course?._id ?? s.course)))];
  const prerequisitesByCode = courseIds.length ? await loadPrerequisites(courseIds) : {};

  // 4. The rules decide
  const result = validateSchedule({
    slots,
    mandatoryCandidates,
    exemptCodes,
    prerequisitesByCode,
    passedCodes: completedCodes(outcomes.attemptedCodes, outcomes.failed),
    allowance: calcAllowance(student.currentSemester, student.academicStanding),
    approvedExtraHours,
  });

  return {
    student: { id: student._id, studentId: student.studentId, fullName: student.fullName, major: student.major },
    term: { _id: term._id, name: term.name, season: term.season },
    schedule: { scheduleId: schedule.scheduleId, status: schedule.status },
    ...result,
  };
}
