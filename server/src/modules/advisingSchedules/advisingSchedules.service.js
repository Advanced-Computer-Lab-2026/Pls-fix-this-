// Service: loads data, applies the rules, throws errors (advising students' draft schedules).
// The schedules themselves belong to the schedules module, so they are read and created
// through its service (guide convention 2).
import mongoose from 'mongoose';
import { ScheduleCourse } from './advisingSchedules.model.js';
import {
  draftBlocker, canOpenDraft, addCourseBlocker, removeCourseBlocker, creditHours, saveBlocker, attachSlots,
  EDITABLE_STATUSES, readyBlocker, courseListIssues, hoursIssue, readinessIssues,
} from './advisingSchedules.rules.js';
import {
  findStudentSchedule, findLatestSchedule, createDraftSchedule, getScheduleWeek, touchSchedule,
  replaceScheduleSlots, markScheduleReady,
} from '../schedules/schedules.service.js';
import { getScheduleValidation } from '../eligible-courses/eligible-courses.service.js';
import { notifyStudent } from '../notifications/notifications.service.js';
import { getTermById, assertBeforeDeadline } from '../academicTerms/academicTerms.service.js';
import { findUserById } from '../users/users.service.js';
import { getStudentPreferences } from '../schedule-preferences/schedule-preferences.service.js';
import { getEligibleCourses } from '../eligible-courses/eligible-courses.service.js';
import { getOfferingById, releaseSeats } from '../courseOfferings/courseOfferings.service.js';
import { getCoursesByIds } from '../courses/courses.service.js';
import { getMandatoryCandidates, getAdvisingSummary } from '../advising/advising.service.js';
import { termAllowance, isBachelorProject, bachelorCourseProblems, bachelorLimitProblems } from '../advising/advising.rules.js';
import { getActiveExtraHours } from '../extra-hours/extra-hours.service.js';
import { AppError, NotFoundError, ForbiddenError, ConflictError } from '../../core/errors/AppError.js';
// Sprint 3: an advisor on sick leave may still view (never act for) the students covered for them
import { isOnLeaveAdvisorOf } from '../advisor-leaves/advisor-leaves.rules.js';

// The student (404), who may plan for them (403), and that they can have a draft at all (400).
// Shared by every draft action.
async function loadPlannableStudent(studentId, user, { view = false } = {}) {
  const student = await findUserById(studentId);
  if (!student) throw new NotFoundError('Student not found');
  if (!canOpenDraft(user, student) && !(view && isOnLeaveAdvisorOf(user, student))) {
    throw new ForbiddenError(`${student.fullName} is not one of your advising students`);
  }
  return student;
}

// req 62 — create an advising student's Draft for a term: an empty container (no courses, no
// slots, no tutorial group, version 0), shown with the student's preferences (Team 5's panel).
// The draft stays hidden from the student until req 80, and the workflow status (Not Started ->
// Draft) is worked out by Team 2's calculator from the schedule, never written here.
export async function openDraftSchedule(studentId, termId, user) {
  // 1. the student and the term must exist (404)
  const student = await loadPlannableStudent(studentId, user);
  const term = await getTermById(termId);
  // the advising deadline of the term applies to staff too (403 once it has passed, reqs 16-17)
  await assertBeforeDeadline(term._id, 'advising');

  // 2. an active advising student (400): checked on its own first, so a normal student who already
  //    has a schedule still gets 400 "not an advising student", not 409
  const notPlannable = draftBlocker(student, null);
  if (notPlannable) throw new AppError(400, `${student.fullName} ${notPlannable}`);

  // 3. with no schedule in this term yet (409)
  const existing = await findStudentSchedule(student._id, term._id);
  const blocked = draftBlocker(student, existing);
  if (blocked) throw new ConflictError(`${student.fullName} ${blocked}`);

  // 4. create the empty Draft
  const schedule = await createDraftSchedule(student._id, term._id, user.id);

  // 5. the student's preferences (Team 5). None submitted is not an error: their function returns
  //    a message instead, and the draft is created anyway
  const { slots, week, daysOff } = await getScheduleWeek(schedule._id);
  const preferences = await getStudentPreferences(user, student.studentId, term._id);

  return {
    schedule: {
      scheduleId: schedule._id, studentId: student._id, termId: term._id,
      status: schedule.status, version: schedule.version,
      courses: [], slots, week, daysOff,
    },
    preferences,
  };
}

// The courses in a draft, with their code, name and credit hours (looked up, never stored), by code
async function listDraftCourses(scheduleId) {
  const rows = await ScheduleCourse.find({ scheduleId }).lean();
  const courses = await getCoursesByIds(rows.map((row) => row.course));
  const byId = new Map(courses.map((course) => [String(course._id), course]));
  return rows
    .map((row) => {
      const course = byId.get(String(row.course));
      return {
        courseId: row.course,
        courseCode: course?.code,
        courseName: course?.name,
        creditHours: course?.creditHours ?? 0,
        courseType: course?.courseType ?? null, // core / elective / huma (the UI's Elective badge)
        offeringId: row.offering,
        mandatory: row.mandatory,
      };
    })
    .sort((a, b) => String(a.courseCode).localeCompare(String(b.courseCode)));
}

// The draft's hours: selected (every course in it), allowed (Team 5's req 59 summary) and activated
// extra hours for the term (Team 2). Both teams are read through their services.
async function loadHours(student, termId, draftCourses) {
  const [summary, extra] = await Promise.all([
    getAdvisingSummary(student.studentId),
    getActiveExtraHours(student._id, termId),
  ]);
  return creditHours({
    selected: draftCourses.reduce((sum, c) => sum + c.creditHours, 0),
    // Team 5, req 60: in the bachelor semester (the draft holds the bachelor project) the allowance
    // is the project's hours; the courses taken with it are extra hours (Team 2's flow)
    allowed: termAllowance({ allowedHours: summary.allowance.allowedHours, draftCourses }),
    extra,
  });
}

// req 73 — the draft's credit hours while it is being built: selected, allowed, extra and remaining
// (negative, with a warning, when over the limit). Read-only: works in any status, changes nothing.
export async function getCreditHours(studentId, termId, user) {
  // 1. the student (404 / 403 / 400) and the term (404)
  const student = await loadPlannableStudent(studentId, user, { view: true });
  const blocked = draftBlocker(student, null);
  if (blocked) throw new AppError(400, `${student.fullName} ${blocked}`);
  const term = await getTermById(termId);

  // 2. the draft (404 until req 62 creates it)
  const schedule = await findStudentSchedule(student._id, term._id);
  if (!schedule) throw new NotFoundError('The student has no draft schedule for this term; create the draft first');

  // 3. its courses and the shared calculation (the same one req 71 uses as its limit)
  const courses = await listDraftCourses(schedule._id);
  return {
    scheduleId: schedule._id,
    status: schedule.status,
    hours: await loadHours(student, term._id, courses),
  };
}

// req 74 — the student, the term and their draft, shared by Save and Resume (404 / 403 / 400)
async function loadDraft(studentId, termId, user, options = {}) {
  const student = await loadPlannableStudent(studentId, user, options);
  const blocked = draftBlocker(student, null);
  if (blocked) throw new AppError(400, `${student.fullName} ${blocked}`);
  const term = await getTermById(termId);
  const schedule = await findStudentSchedule(student._id, term._id);
  return { student, term, schedule };
}

// req 74 — who saved the draft last and when (every change in 71 and 72, and every Save, records it)
async function lastSaved(schedule) {
  const by = schedule.updatedBy ? await findUserById(schedule.updatedBy) : null;
  return {
    lastSavedAt: schedule.updatedAt,
    lastSavedBy: by ? { id: by._id, fullName: by.fullName, email: by.gucEmail, role: by.role } : null,
  };
}

// req 74 — Save: store the draft exactly as it is, with no validation (missing courses, slots and
// clashes are only checked at req 80). Every change is already saved as it happens; this records the
// moment and who saved it, so the advisor gets a confirmation. The status does not change.
export async function saveDraft(studentId, termId, user) {
  const { term, schedule } = await loadDraft(studentId, termId, user);
  // the advising deadline of the term applies to staff too (403 once it has passed, reqs 16-17)
  await assertBeforeDeadline(term._id, 'advising');
  const problem = saveBlocker(schedule);
  if (problem) throw new AppError(problem.status, problem.message);

  await touchSchedule(schedule._id, user.id);
  const saved = await findStudentSchedule(schedule.student, schedule.termId);
  return {
    message: 'Draft saved',
    scheduleId: saved._id,
    status: saved.status,
    ...(await lastSaved(saved)),
  };
}

// req 74 — Resume: the saved draft with everything needed to carry on: its courses (each with the
// slots assigned to it), the weekly calendar, the hours summary (req 73) and the student's
// preferences (Team 5). Read-only, works in any status.
export async function getDraft(studentId, termId, user) {
  const { student, term, schedule } = await loadDraft(studentId, termId, user, { view: true });
  if (!schedule) throw new NotFoundError('The student has no draft schedule for this term; create the draft first');

  const [courses, { slots, week, daysOff }, preferences, saved] = await Promise.all([
    listDraftCourses(schedule._id),
    getScheduleWeek(schedule._id),
    getStudentPreferences(user, student.studentId, term._id),
    lastSaved(schedule),
  ]);
  return {
    schedule: {
      scheduleId: schedule._id, studentId: student._id, termId: term._id,
      status: schedule.status, version: schedule.version, ...saved,
      courses: attachSlots(courses, slots), slots, week, daysOff,
    },
    hours: await loadHours(student, term._id, courses),
    preferences,
  };
}

// req 80 — every issue in a draft, split into blocking and warnings: Team 3's validation (req 79)
// plus the checks it can't do yet (the course list, and hours with active extra hours only).
// Shared by Mark ready and the read-only readiness check, so both always agree.
async function checkReadiness(student, term, schedule, user) {
  const [validation, courses, { slots }] = await Promise.all([
    getScheduleValidation(user, student.studentId, term._id),
    listDraftCourses(schedule._id),
    getScheduleWeek(schedule._id),
  ]);
  const hours = await loadHours(student, term._id, courses);
  // Team 5, req 60: a bachelor semester over 2 core courses or 2 humanities can't be marked ready
  const bachelorIssues = courses.some((c) => isBachelorProject(c.courseCode))
    ? bachelorCourseProblems(courses).map((message) => ({ type: 'bachelorLimit', severity: 'blocking', courseCode: null, message }))
    : [];
  const { blocking, warnings } = readinessIssues(validation.issues, [
    ...courseListIssues(courses, slots),
    hoursIssue(hours),
    ...bachelorIssues,
  ].filter(Boolean), { hasCourses: courses.length > 0 });
  return { blocking, warnings, hours };
}

// req 80 — the issues Mark ready would find, as a list, without changing anything (the UI's issues
// panel). Read-only: works in any status. ready is true when nothing blocks.
export async function getReadiness(studentId, termId, user) {
  const { student, term, schedule } = await loadDraft(studentId, termId, user, { view: true });
  if (!schedule) throw new NotFoundError('The student has no draft schedule for this term; create the draft first');
  const { blocking, warnings, hours } = await checkReadiness(student, term, schedule, user);
  return { scheduleId: schedule._id, status: schedule.status, ready: blocking.length === 0, blocking, warnings, hours };
}

// req 80 — mark a complete, valid draft Ready for Student Review. Runs Team 3's validation (req 79)
// plus the checks it can't do yet (the course list, and hours with active extra hours only); any
// blocking issue refuses it with the whole list. Then the student can view it read-only (req 31),
// send slot-change requests (reqs 40-42) and is notified. The version doesn't change (req 81 does).
export async function markReady(studentId, termId, user) {
  // 1. the student, the term and the draft (404 / 403 / 400), still a Draft or Reopened (409)
  const { student, term, schedule } = await loadDraft(studentId, termId, user);
  // the advising deadline of the term applies to staff too (403 once it has passed, reqs 16-17)
  await assertBeforeDeadline(term._id, 'advising');
  const problem = readyBlocker(schedule);
  if (problem) throw new AppError(problem.status, problem.message);

  // 2. every issue; any blocking one refuses it, with the whole list (409)
  const { blocking, warnings, hours } = await checkReadiness(student, term, schedule, user);
  if (blocking.length) {
    throw new ConflictError(
      `The schedule can't be marked Ready for Student Review (${blocking.length} issue(s)): ${blocking.map((i) => i.message).join('; ')}`
    );
  }

  // 4. set the status, only if nobody changed it meanwhile
  const marked = await markScheduleReady(schedule._id, EDITABLE_STATUSES, user.id);
  if (!marked) throw new ConflictError('The schedule was changed meanwhile; reload it and try again');

  // 5. tell the student (req 117)
  await notifyStudent(student._id, 'schedule_ready_for_review', {
    title: 'Your schedule is ready for review',
    message: `Your advising schedule for ${term.name} is ready. You can view it and request slot changes before the advising deadline.`,
  });

  return {
    message: 'Schedule marked Ready for Student Review',
    scheduleId: schedule._id,
    status: 'Ready for Student Review',
    version: schedule.version,
    hours,
    warnings,
  };
}

// req 71 — add an eligible, non-mandatory course to an advising student's Draft.
// Only the course is recorded ("this student will take CSEN 704"): its lecture, tutorial and lab
// slots are picked later (Team 3, req 76).
export async function addCourse(studentId, termId, offeringId, user) {
  // 1. the student (404 / 403 / 400, as when creating the draft)
  const student = await loadPlannableStudent(studentId, user);
  const blocked = draftBlocker(student, null);
  if (blocked) throw new AppError(400, `${student.fullName} ${blocked}`);
  // the advising deadline of the term applies to staff too (403 once it has passed, reqs 16-17)
  await assertBeforeDeadline(termId, 'advising');

  // 2. what the student may take (Team 3, req 70; also 404 for an unknown term), their mandatory
  //    courses (Team 5), their schedule in the term and the picked offering (404). Both teams'
  //    functions take the university id.
  const [eligible, mandatory, schedule, offering] = await Promise.all([
    getEligibleCourses(user, student.studentId, termId),
    getMandatoryCandidates(student.studentId),
    findStudentSchedule(student._id, termId),
    getOfferingById(offeringId),
  ]);
  const [course] = await getCoursesByIds([offering.course]);
  if (!course) throw new NotFoundError('Course not found');

  // 3. the draft's courses and hours as they are now
  const draftCourses = schedule ? await listDraftCourses(schedule._id) : [];
  const hours = await loadHours(student, termId, draftCourses);

  // 4. may it be added?
  const problem = addCourseBlocker({
    schedule,
    courseId: course._id,
    courseCode: course.code,
    courseHours: course.creditHours,
    offeringId,
    studentMajor: student.major,
    draftCourseIds: draftCourses.map((c) => c.courseId),
    mandatoryCodes: mandatory.map((m) => m.courseCode),
    eligible,
    hours,
  });
  if (problem) throw new AppError(problem.status, problem.message);
  // Team 5, req 60: the bachelor project only for a student eligible for it (req 59), whether it is
  // added from the Bachelor project panel or as a course
  if (isBachelorProject(course.code)) {
    const { bachelorEligibility } = await getAdvisingSummary(student.studentId);
    if (!bachelorEligibility.eligible) {
      throw new AppError(400, `${student.fullName} is not eligible for the bachelor project yet (see the bachelor-project eligibility)`);
    }
  }
  // Team 5, req 60: in the bachelor semester at most 2 core courses and 2 humanities go with the project
  if (draftCourses.some((c) => isBachelorProject(c.courseCode))) {
    const tooMany = bachelorLimitProblems({
      taken: draftCourses.filter((c) => !isBachelorProject(c.courseCode)),
      adding: [{ courseCode: course.code, courseType: course.courseType }],
    });
    if (tooMany.length) throw new AppError(400, tooMany.join('; '));
  }

  // 5. save it; the unique index catches the same course added twice at the same moment
  try {
    await ScheduleCourse.create({
      scheduleId: schedule._id, course: course._id, offering: offering._id, mandatory: false, addedBy: user.id,
    });
  } catch (error) {
    if (error.code === 11000) throw new ConflictError(`${course.code} is already in the draft`);
    throw error;
  }
  await touchSchedule(schedule._id, user.id);

  // 6. the draft's courses and the updated hours
  const courses = await listDraftCourses(schedule._id);
  return {
    scheduleId: schedule._id,
    course: courses.find((c) => String(c.courseId) === String(course._id)),
    courses,
    hours: creditHours({
      selected: courses.reduce((sum, c) => sum + c.creditHours, 0),
      allowed: hours.allowed,
      extra: hours.extra,
    }),
  };
}

// req 72 — remove a non-mandatory course from an advising student's Draft. If the course already
// has slots (Team 3, req 76), its slot assignments are deleted and each seat is given back, in the
// same transaction as deleting the course: if anything fails nothing changes, so a seat is never
// freed while the course stays.
export async function removeCourse(studentId, termId, courseId, user) {
  // 1. the student (404 / 403 / 400) and the term (404)
  const student = await loadPlannableStudent(studentId, user);
  const blocked = draftBlocker(student, null);
  if (blocked) throw new AppError(400, `${student.fullName} ${blocked}`);
  const term = await getTermById(termId);
  // the advising deadline of the term applies to staff too (403 once it has passed, reqs 16-17)
  await assertBeforeDeadline(term._id, 'advising');

  // 2. the draft, the course's row in it, and the course (Team 3's catalogue) for its code
  const schedule = await findStudentSchedule(student._id, term._id);
  const [draftCourse, [course]] = await Promise.all([
    schedule ? ScheduleCourse.findOne({ scheduleId: schedule._id, course: courseId }).lean() : null,
    getCoursesByIds([courseId]),
  ]);
  const courseCode = course?.code ?? 'This course';

  // 3. may it be removed? (editable draft, in it, not mandatory)
  const problem = removeCourseBlocker({ schedule, draftCourse, courseCode });
  if (problem) throw new AppError(problem.status, problem.message);

  // 4. its slots and seats, then the course, together
  const releasedSlots = await dropDraftCourse(schedule, draftCourse, courseCode, user.id);

  // 5. the draft's courses and hours after the removal
  const courses = await listDraftCourses(schedule._id);
  return {
    scheduleId: schedule._id,
    removed: { courseId: draftCourse.course, courseCode, releasedSlots },
    courses,
    hours: await loadHours(student, term._id, courses),
  };
}

// Takes one course out of a draft (reqs 72 and 69): if it has slots (Team 3, req 76), their
// assignments are deleted and each seat is given back, in the same transaction as deleting the
// course, so if anything fails nothing changes. Returns how many slots were released.
// userId: who made the change (recorded on the schedule), or null when not known.
async function dropDraftCourse(schedule, draftCourse, courseCode, userId) {
  // the course's slots in the draft, if any (the schedule's slots carry their course code)
  const { slots } = await getScheduleWeek(schedule._id);
  const slotIds = slots.filter((slot) => slot.courseCode === courseCode).map((slot) => slot.slotId);

  // the slot assignments (Team 4) and the seats (Team 3) first: if someone removed a slot meanwhile,
  // replaceScheduleSlots throws 409 before any seat is freed, so a seat is never given back twice
  await mongoose.connection.transaction(async (session) => {
    if (slotIds.length) {
      await replaceScheduleSlots(schedule._id, slotIds, [], { session });
      await releaseSeats(slotIds, { session });
    }
    const { deletedCount } = await ScheduleCourse.deleteOne({ _id: draftCourse._id }, { session });
    if (!deletedCount) throw new ConflictError(`${courseCode} was already removed from the draft`);
  });
  if (userId) await touchSchedule(schedule._id, userId);
  return slotIds.length;
}

// req 69 (called by Team 5 when the Coordinator approves a mandatory-course removal): "approval
// removes the course from the mandatory list and any unprocessed draft schedule". Team 5 has already
// checked who may approve, so there is no permission or mandatory check here.
//   studentId:  the student's database id (the removal request's `student`)
//   courseCode: the course to take out, e.g. "CSEN 401"
//   userId:     the Coordinator who approved (optional; recorded as the schedule's last editor)
// When the student has no unprocessed schedule, or the course is not in it, nothing changes and
// nothing is thrown: approval may come before the draft exists, and from then on the course is
// left out of the mandatory list, so it is not added later. Throws only when the removal fails.
// Returns { removed, scheduleId, releasedSlots }.
export async function removeMandatoryCourse(studentId, courseCode, userId = null) {
  // 1. the student's unprocessed schedule: their latest one, unless it is already Processed
  const schedule = await findLatestSchedule(studentId);
  if (!schedule || schedule.status === 'Processed') return { removed: false, scheduleId: null, releasedSlots: 0 };

  // 2. the course's row in it, found by code (Team 3's catalogue gives each row's code)
  const rows = await ScheduleCourse.find({ scheduleId: schedule._id }).lean();
  const courses = await getCoursesByIds(rows.map((row) => row.course));
  const course = courses.find((c) => c.code === courseCode);
  const draftCourse = course && rows.find((row) => String(row.course) === String(course._id));
  if (!draftCourse) return { removed: false, scheduleId: schedule._id, releasedSlots: 0 };

  // 3. its slots and seats, then the course, together
  const releasedSlots = await dropDraftCourse(schedule, draftCourse, courseCode, userId);
  return { removed: true, scheduleId: schedule._id, releasedSlots };
}

// req 63 (written by Team 5, the one function they added here; Shared Contracts: drafts change only
// through this service): put the mandatory courses Team 5 selected into the student's draft, all or
// none. Team 5 has already checked that the draft is editable, that each course is one of the
// student's mandatory courses with a published offering in the term, and that the hours fit, so
// there is no permission or eligibility check here. The rows are marked mandatory, so req 72 refuses
// to remove them (only an approved removal request does, req 69 / removeMandatoryCourse).
//   scheduleId: the draft; courses: [{ courseId, offeringId }]; userId: who selected them
// Throws 409 when one of the courses is already in the draft (nothing is added then).
export async function addMandatoryCourses(scheduleId, courses, userId) {
  try {
    await mongoose.connection.transaction(async (session) => {
      await ScheduleCourse.insertMany(
        courses.map(({ courseId, offeringId }) => ({
          scheduleId, course: courseId, offering: offeringId, mandatory: true, addedBy: userId,
        })),
        { session }
      );
    });
  } catch (error) {
    if (error.code === 11000) throw new ConflictError('One of these courses is already in the draft; reload it and try again');
    throw error;
  }
  await touchSchedule(scheduleId, userId);
  return listDraftCourses(scheduleId);
}
