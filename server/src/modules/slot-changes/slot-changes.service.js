// Service: loads data, applies the rules, throws errors (slot-change requests, reqs 40-42)
import { SlotChangeRequest } from './slot-changes.model.js';
import { slotChangeBlockers, canWithdrawSlotChange } from './slot-changes.rules.js';
// Other modules are used only through their services (guide convention 2)
import { findLatestSchedule, scheduleHasSlot } from '../schedules/schedules.service.js';
import { findSlotsByIds } from '../courseOfferings/courseOfferings.service.js';
import { assertBeforeDeadline } from '../academicTerms/academicTerms.service.js';
import { findUserById } from '../users/users.service.js';
import { notifyStudent } from '../notifications/notifications.service.js';
// req 119: the student's Advisor hears when a request is submitted or withdrawn (Team 2)
import { notifySlotChangeSubmitted, notifySlotChangeWithdrawn } from '../staff-notifications/staff-notifications.service.js';
import { NotFoundError, ForbiddenError, ConflictError } from '../../core/errors/AppError.js';
// req 43 (Advisor / Coordinator list)
import { seesAllSlotChanges } from './slot-changes.rules.js';
import { findStudents } from '../users/users.service.js';
// reqs 44-45 (search and filter the list)
import { textPattern, codePattern, buildListFilter } from './slot-changes.rules.js';
import { listSlotChangesQuerySchema } from './slot-changes.validation.js';
import { findCourseIdsByCode } from '../courses/courses.service.js';
// req 46 (one request's details)
import { canViewSlotChange } from './slot-changes.rules.js';
import { getTermById } from '../academicTerms/academicTerms.service.js';
import { getScheduleView } from '../schedules/schedules.service.js';
// req 47 (compare the current slot with the alternatives)
import { compareAlternatives } from './slot-changes.rules.js';
import { findSlots } from '../courseOfferings/courseOfferings.service.js';
// req 48 (approve or reject): the seats (Team 3) and the schedule's slot rows (Team 4) change in one
// transaction, each through its owner's service
import mongoose from 'mongoose';
import { checkDecision, decisionNotification } from './slot-changes.rules.js';
import { reserveSeats, releaseSeats } from '../courseOfferings/courseOfferings.service.js';
import { replaceScheduleSlots } from '../schedules/schedules.service.js';
import { AppError } from '../../core/errors/AppError.js';
// Sprint 3: an advisor on sick leave may still view (never act for) the students covered for them
import { isOnLeaveAdvisorOf } from '../advisor-leaves/advisor-leaves.rules.js';

// A slot as the student sees it (or just its id, if Team 3 has deleted it since)
function slotView(slot, slotId) {
  if (!slot) return { slotId, removed: true };
  return {
    slotId: slot._id, type: slot.type, groupNumber: slot.groupNumber, day: slot.day,
    startTime: slot.startTime, endTime: slot.endTime, room: slot.room,
    instructor: slot.instructor?.name ?? null,
  };
}

// A request as the student sees it, with the slot it is about.
// answer (req 41): { approvedSlot, responder } once an Advisor or Coordinator has responded
function toRequestView(request, slot, answer = {}) {
  const responded = Boolean(request.respondedAt || request.respondedBy);
  return {
    requestId: request._id,
    status: request.status,
    course: slot?.course ? { code: slot.course.code, name: slot.course.name } : null,
    componentType: request.componentType,
    currentSlot: slotView(slot, request.currentSlotId),
    preferenceNote: request.preferenceNote ?? '',
    createdAt: request.createdAt,
    // the Advisor's or Coordinator's response; the approved replacement slot when Approved
    response: responded
      ? {
          respondedBy: answer.responder
            ? { name: answer.responder.fullName, role: answer.responder.role }
            : null,
          respondedAt: request.respondedAt ?? null,
          note: request.responseNote ?? '',
          approvedSlot: request.approvedSlotId ? slotView(answer.approvedSlot, request.approvedSlotId) : null,
        }
      : null,
    withdrawnAt: request.withdrawnAt ?? null,
  };
}

// req 40 — an advising student asks to change one lecture, tutorial or lab slot of their completed
// schedule, before it is processed and before the advising deadline. They cannot change it themselves:
// an Advisor or Coordinator answers the request (Team 3, reqs 43-48).
export async function requestSlotChange(user, { slotId, preferenceNote }) {
  // 1. only advising students (403)
  const account = await findUserById(user.id);
  if (account?.studentType !== 'advising') throw new ForbiddenError('Only advising students can request slot changes');

  // 2. their schedule (404)
  const schedule = await findLatestSchedule(user.id);
  if (!schedule) throw new NotFoundError('You have no schedule yet');

  // 3. the rules: Ready for Student Review, the slot is theirs, no pending request for it yet (409)
  const facts = {
    slotInSchedule: await scheduleHasSlot(schedule._id, slotId),
    alreadyPending: Boolean(await SlotChangeRequest.exists({ student: user.id, currentSlotId: slotId, status: 'Pending' })),
  };
  const reasons = slotChangeBlockers(schedule, facts);
  if (reasons.length) throw new ConflictError(reasons.join(', '));

  // 4. the advising deadline of the schedule's term (403 once it has passed)
  await assertBeforeDeadline(schedule.termId, 'advising');

  // 5. the slot itself (Team 3): its course and type become the request's course and component
  const [slot] = await findSlotsByIds([slotId]);
  if (!slot) throw new NotFoundError('Slot not found');

  let request;
  try {
    request = await SlotChangeRequest.create({
      student: user.id,
      scheduleId: schedule._id,
      termId: schedule.termId,
      courseId: slot.course._id,
      componentType: slot.type,
      currentSlotId: slot._id,
      preferenceNote: preferenceNote || undefined,
    });
  } catch (err) {
    // two submissions at the same moment: the one-pending-per-slot index stops the second
    if (err.code === 11000) throw new ConflictError('You already have a pending request for this slot');
    throw err;
  }
  // 6. tell the student's advisor (req 119). The request is already saved, so a failed
  //    notification is only logged.
  await notifySlotChangeSubmitted({ studentId: user.id, courseCode: slot.course.code, componentType: slot.type });

  return toRequestView(request.toObject(), slot);
}

// The ids of a list of students
const idsOf = (students) => students.map((student) => student._id);

// reqs 43-45 — an Advisor sees the slot-change requests of the advising students assigned to them; a
// Coordinator sees every advising student's request. Newest first.
// query (all optional, combined with AND):
//   status, termId (req 43);
//   search: a student ID, part of a student's name, or part of a course code (req 44);
//   advisorId, courseCode, from, to: the student's Advisor, the course, the submission dates (req 45)
export async function listSlotChangeRequests(user, query = {}) {
  // Express 5 doesn't keep the validated query, so it is read through the same schema here
  // (dates parsed, "csen401" read as "CSEN 401")
  const { status, termId, search, advisorId, courseCode, from, to } =
    listSlotChangesQuerySchema.validate(query, { stripUnknown: true }).value;

  // 1. Whose requests (Team 2's users service): an Advisor only their currently assigned advising
  //    students (req 43), and only the chosen Advisor's students (req 45)
  const studentScopes = [];
  if (!seesAllSlotChanges(user.role)) {
    studentScopes.push(idsOf(await findStudents({ advisorId: user.id, studentType: 'advising' })));
  }
  if (advisorId) {
    studentScopes.push(idsOf(await findStudents({ advisorId, studentType: 'advising' })));
  }

  // 2. Req 44: the students whose ID or name contains the text, and the courses whose code does
  let searchMatch = null;
  if (search) {
    const [students, courseIds] = await Promise.all([
      findStudents({ studentType: 'advising', $or: [{ studentId: textPattern(search) }, { fullName: textPattern(search) }] }),
      findCourseIdsByCode(codePattern(search)),
    ]);
    searchMatch = { studentIds: idsOf(students), courseIds };
  }

  // 3. Req 45: the chosen course (Team 3's catalogue, deleted courses included)
  const courseIds = courseCode ? await findCourseIdsByCode(courseCode) : null;

  // 4. The requests, newest first
  const filter = buildListFilter({ status, termId, from, to, studentScopes, search: searchMatch, courseIds });
  const requests = await SlotChangeRequest.find(filter).sort({ createdAt: -1 }).lean();
  if (!requests.length) return [];

  // 5. Who asked (with their Advisor) and which slots, one query each
  const requesterIds = [...new Set(requests.map((request) => String(request.student)))];
  const students = await findStudents({ _id: { $in: requesterIds } });
  const studentOf = new Map(students.map((student) => [String(student._id), student]));
  const slots = await findSlotsByIds([...new Set(requests.map((request) => String(request.currentSlotId)))]);
  const slotOf = new Map(slots.map((slot) => [String(slot._id), slot]));

  // 4. The same view the student gets, plus who the student is and the answer once there is one
  return requests.map((request) => {
    const student = studentOf.get(String(request.student));
    return {
      ...toRequestView(request, slotOf.get(String(request.currentSlotId))),
      student: student
        ? {
            _id: student._id,
            fullName: student.fullName,
            studentId: student.studentId,
            gucEmail: student.gucEmail,
            // req 45: the Advisor the list can be filtered by
            advisor: student.advisorId
              ? { _id: student.advisorId._id, fullName: student.advisorId.fullName }
              : null,
          }
        : { _id: request.student },
      termId: request.termId,
      respondedAt: request.respondedAt ?? null,
      responseNote: request.responseNote ?? '',
      withdrawnAt: request.withdrawnAt ?? null,
    };
  });
}

// req 41 — my slot-change requests, newest first: status (Pending, Approved, Rejected, Withdrawn),
// the slot each is about, and the Advisor's or Coordinator's response with any approved slot
export async function listMySlotChangeRequests(user) {
  const account = await findUserById(user.id);
  if (account?.studentType !== 'advising') throw new ForbiddenError('Only advising students have slot-change requests');

  const requests = await SlotChangeRequest.find({ student: user.id }).sort({ createdAt: -1 }).lean();

  // every slot (current and approved) in one call to Team 3, not one call per request
  const slotIds = [...new Set(requests.flatMap((r) => [r.currentSlotId, r.approvedSlotId]).filter(Boolean).map(String))];
  const slotById = new Map((await findSlotsByIds(slotIds)).map((slot) => [String(slot._id), slot]));

  // who responded: each Advisor or Coordinator looked up once
  const responderIds = [...new Set(requests.map((r) => r.respondedBy).filter(Boolean).map(String))];
  const responders = new Map(
    (await Promise.all(responderIds.map((id) => findUserById(id)))).filter(Boolean).map((u) => [String(u._id), u])
  );

  return {
    requests: requests.map((request) => toRequestView(request, slotById.get(String(request.currentSlotId)), {
      approvedSlot: request.approvedSlotId && slotById.get(String(request.approvedSlotId)),
      responder: request.respondedBy && responders.get(String(request.respondedBy)),
    })),
  };
}

// req 42 — withdraw my own pending request (an approved, rejected or withdrawn one cannot be).
// No deadline check: withdrawing only takes back a request, it changes nothing in the schedule.
export async function withdrawSlotChange(user, requestId) {
  // 1. only my own request; someone else's looks the same as one that doesn't exist (404)
  const request = await SlotChangeRequest.findOne({ _id: requestId, student: user.id }).lean();
  if (!request) throw new NotFoundError('Slot-change request not found');

  // 2. only while it is Pending (409)
  if (!canWithdrawSlotChange(request)) {
    throw new ConflictError(`Only a pending request can be withdrawn; this one is ${request.status}`);
  }

  // 3. save only if it is still Pending at this moment (an Advisor may be answering it right now)
  const { modifiedCount } = await SlotChangeRequest.updateOne(
    { _id: requestId, student: user.id, status: 'Pending' },
    { status: 'Withdrawn', withdrawnAt: new Date() }
  );
  if (!modifiedCount) throw new ConflictError('The request was answered meanwhile; reload your requests');

  // 4. the withdrawn request, as req 41 shows it
  const updated = await SlotChangeRequest.findById(requestId).lean();
  const [slot] = await findSlotsByIds([updated.currentSlotId]);

  // 5. tell the student's advisor no response is needed any more (req 119; a failure is only logged)
  await notifySlotChangeWithdrawn({ studentId: user.id, courseCode: slot?.course?.code, componentType: slot?.type ?? updated.componentType });
  return toRequestView(updated, slot);
}

// req 46 — one request, opened from the Advisor's or Coordinator's list (reqs 43-45), with
// everything about it: the student (with their Advisor, major and semester), the term, the slot
// they want to change, their preference note, the student's schedule status, and the response once
// there is one (who answered, when, the note and the approved replacement slot). Read-only.
export async function getSlotChangeRequest(user, requestId) {
  // 1. The request (404)
  const request = await SlotChangeRequest.findById(requestId).lean();
  if (!request) throw new NotFoundError('Slot-change request not found');

  // 2. The student (Team 2's users service) and whether this user may open it (403): the same
  //    people who see it in the list
  const [student] = await findStudents({ _id: request.student });
  if (!canViewSlotChange(user, student) && !isOnLeaveAdvisorOf(user, student)) {
    throw new ForbiddenError(`This request is from a student who is not one of your advising students`);
  }

  // 3. The slots (Team 3), who answered, the term, and the student's schedule for the term
  //    (Team 4; it may have been removed since, so a missing one is not an error)
  const slotIds = [request.currentSlotId, request.approvedSlotId].filter(Boolean);
  const [slots, responder, term, schedule] = await Promise.all([
    findSlotsByIds(slotIds),
    request.respondedBy ? findUserById(request.respondedBy) : null,
    getTermById(request.termId).catch((err) => {
      if (err instanceof NotFoundError) return null;
      throw err;
    }),
    getScheduleView(request.student, request.termId, user).catch((err) => {
      if (err instanceof NotFoundError) return null;
      throw err;
    }),
  ]);
  const slotOf = new Map(slots.map((slot) => [String(slot._id), slot]));
  const currentSlot = slotOf.get(String(request.currentSlotId));

  // 4. The same view as the list and the student's own page, with the full details added
  return {
    ...toRequestView(request, currentSlot, {
      approvedSlot: request.approvedSlotId && slotOf.get(String(request.approvedSlotId)),
      responder,
    }),
    course: currentSlot?.course
      ? { code: currentSlot.course.code, name: currentSlot.course.name, creditHours: currentSlot.course.creditHours }
      : null,
    student: student
      ? {
          _id: student._id,
          fullName: student.fullName,
          studentId: student.studentId,
          gucEmail: student.gucEmail,
          major: student.major,
          currentSemester: student.currentSemester,
          advisor: student.advisorId
            ? { _id: student.advisorId._id, fullName: student.advisorId.fullName, gucEmail: student.advisorId.gucEmail }
            : null,
        }
      : { _id: request.student },
    term: term ? { _id: term._id, name: term.name } : { _id: request.termId },
    schedule: schedule ? { scheduleId: schedule.scheduleId, status: schedule.status } : null,
    updatedAt: request.updatedAt,
  };
}

// Reqs 47-48: a request and its student, if this user may answer it: the student's own Advisor or a
// Coordinator, the same people who see it in the list (404 unknown, 403 not theirs)
async function loadAnswerable(user, requestId) {
  const request = await SlotChangeRequest.findById(requestId).lean();
  if (!request) throw new NotFoundError('Slot-change request not found');
  const [student] = await findStudents({ _id: request.student });
  if (!canViewSlotChange(user, student)) {
    throw new ForbiddenError('This request is from a student who is not one of your advising students');
  }
  return { request, student };
}

// Reqs 47-48: the comparison of the request's slot with its alternatives, from fresh data: the slot
// being changed and the same course and type's slots in published offerings (Team 3), and the
// student's schedule for the term (Team 4; none means no clashes)
async function loadComparison(user, request) {
  const [[current], candidates, schedule, [student]] = await Promise.all([
    findSlotsByIds([request.currentSlotId]),
    findSlots({ termId: request.termId, courseId: request.courseId, type: request.componentType }, { publishedOnly: true }),
    getScheduleView(request.student, request.termId, user).catch((err) => {
      if (err instanceof NotFoundError) return null;
      throw err;
    }),
    findStudents({ _id: request.student }),
  ]);
  if (!current) throw new NotFoundError('The slot this request is about no longer exists');

  // The student's own lecture group in this course (tutorials and labs under it fit best)
  const scheduleSlots = schedule?.slots ?? [];
  const lecture = scheduleSlots.find((s) => s.courseCode === current.course?.code && s.type === 'Lecture');
  const comparison = compareAlternatives({
    current,
    candidates,
    scheduleSlots,
    major: student?.major,
    lectureGroup: lecture?.groupNumber ?? null,
  });
  return { current, schedule, comparison };
}

// req 48 — an Advisor or Coordinator approves or rejects a pending request, with an optional note.
// Rejecting only records the answer. Approving takes the chosen replacement (one of req 47's
// alternatives with a free seat and no clash, checked again now) and, in one transaction, swaps the
// slot in the student's schedule, gives the old seat back and takes the new one only if it is still
// free, and records the answer only if the request is still pending. So two people can never take the
// same last seat, and two staff can never both answer the request. The schedule stays Ready for
// Student Review until every request is resolved and it is processed (req 81).
export async function decideSlotChange(user, requestId, { decision, approvedSlotId, responseNote }) {
  // 1. The request and who may answer it (404 / 403)
  const { request } = await loadAnswerable(user, requestId);
  // the advising deadline of the request's term applies to staff too (403 once it has passed)
  await assertBeforeDeadline(request.termId, 'advising');

  // 2. For an approval: the comparison, from fresh data, and the schedule it changes
  const loaded = decision === 'Approved' ? await loadComparison(user, request) : {};

  // 3. The rules: 409 for the state (answered already, schedule moved on, full, clash), 400 for a wrong slot
  const { problems, conflicts, chosen } = checkDecision({
    request,
    schedule: loaded.schedule ?? null,
    decision,
    approvedSlotId,
    comparison: loaded.comparison,
  });
  if (conflicts.length) throw new ConflictError(conflicts.join(', '));
  if (problems.length) throw new AppError(400, problems.join(', '));

  const answer = {
    status: decision,
    respondedBy: user.id,
    respondedAt: new Date(),
    responseNote: responseNote || undefined,
    ...(decision === 'Approved' ? { approvedSlotId } : {}),
  };
  const stillPending = { _id: request._id, status: 'Pending' };
  const answeredMeanwhile = () => new ConflictError('The request was answered or withdrawn meanwhile; reload it');

  // 4. Save. An approval moves the slot and the seats with the answer, all or nothing.
  if (decision === 'Rejected') {
    const { modifiedCount } = await SlotChangeRequest.updateOne(stillPending, answer);
    if (!modifiedCount) throw answeredMeanwhile();
  } else {
    await mongoose.connection.transaction(async (session) => {
      const { modifiedCount } = await SlotChangeRequest.updateOne(stillPending, answer, { session });
      if (!modifiedCount) throw answeredMeanwhile();
      await replaceScheduleSlots(loaded.schedule.scheduleId, [request.currentSlotId], [approvedSlotId], { session });
      await releaseSeats([request.currentSlotId], { session });
      await reserveSeats([approvedSlotId], { session });
    });
  }

  // 5. Tell the student (req 117). The answer is saved, so a failed notification is only logged.
  try {
    await notifyStudent(
      request.student,
      'slot_change_decision',
      decisionNotification({
        decision,
        courseCode: loaded.current?.course?.code ?? (await findSlotsByIds([request.currentSlotId]))[0]?.course?.code,
        componentType: request.componentType,
        chosen,
        responseNote,
      })
    );
  } catch (err) {
    console.error('Notification failed:', err.message);
  }

  // 6. The answered request, as req 46 shows it
  return getSlotChangeRequest(user, requestId);
}

// req 47 — the student's current slot next to every alternative of the same course and type in the
// term: each with its remaining seats and the clashes it would cause in the student's schedule (the
// slot being given up doesn't count). Read-only: nothing is reserved; req 48 approves the choice.
// The same people who may open the request (req 46) may compare.
export async function getSlotChangeAlternatives(user, requestId) {
  const { request } = await loadAnswerable(user, requestId);
  const { current, comparison } = await loadComparison(user, request);
  return {
    requestId: request._id,
    status: request.status,
    course: current.course ? { code: current.course.code, name: current.course.name } : null,
    componentType: request.componentType,
    preferenceNote: request.preferenceNote ?? '',
    ...comparison,
  };
}

// ---------- Used by other modules ----------

// req 81: how many of this schedule's slot-change requests are still waiting for an answer
export async function countPendingSlotChanges(scheduleId) {
  return SlotChangeRequest.countDocuments({ scheduleId, status: 'Pending' });
}
