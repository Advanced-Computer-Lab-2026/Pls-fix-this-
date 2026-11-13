// Service: loads data, applies the rules, throws errors (slot-change requests, reqs 40-42)
import { SlotChangeRequest } from './slot-changes.model.js';
import { slotChangeBlockers, canWithdrawSlotChange } from './slot-changes.rules.js';
// Other modules are used only through their services (guide convention 2)
import { findLatestSchedule, scheduleHasSlot } from '../schedules/schedules.service.js';
import { findSlotsByIds } from '../courseOfferings/courseOfferings.service.js';
import { assertBeforeDeadline } from '../academicTerms/academicTerms.service.js';
import { findUserById } from '../users/users.service.js';
import { NotFoundError, ForbiddenError, ConflictError } from '../../core/errors/AppError.js';
// req 43 (Advisor / Coordinator list)
import { seesAllSlotChanges } from './slot-changes.rules.js';
import { findStudents } from '../users/users.service.js';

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
  // TODO (Team 1, req 119): notify the student's advisor that a slot-change request was submitted

  return toRequestView(request.toObject(), slot);
}

// req 43 — an Advisor sees the slot-change requests of the advising students assigned to them; a
// Coordinator sees every advising student's request. Newest first.
// filters (optional): { status, termId }
export async function listSlotChangeRequests(user, { status, termId } = {}) {
  const filter = {};
  if (status) filter.status = status;
  if (termId) filter.termId = termId;

  // 1. Whose requests: an Advisor only their currently assigned advising students (Team 2's users service)
  let students = null;
  if (!seesAllSlotChanges(user.role)) {
    students = await findStudents({ advisorId: user.id, studentType: 'advising' });
    filter.student = { $in: students.map((student) => student._id) };
  }

  // 2. The requests, newest first
  const requests = await SlotChangeRequest.find(filter).sort({ createdAt: -1 }).lean();
  if (!requests.length) return [];

  // 3. Who asked (a Coordinator's list can have any student) and which slots, one query each
  if (!students) {
    const ids = [...new Set(requests.map((request) => String(request.student)))];
    students = await findStudents({ _id: { $in: ids } });
  }
  const studentOf = new Map(students.map((student) => [String(student._id), student]));
  const slots = await findSlotsByIds([...new Set(requests.map((request) => String(request.currentSlotId)))]);
  const slotOf = new Map(slots.map((slot) => [String(slot._id), slot]));

  // 4. The same view the student gets, plus who the student is and the answer once there is one
  return requests.map((request) => {
    const student = studentOf.get(String(request.student));
    return {
      ...toRequestView(request, slotOf.get(String(request.currentSlotId))),
      student: student
        ? { _id: student._id, fullName: student.fullName, studentId: student.studentId, gucEmail: student.gucEmail }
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
  return toRequestView(updated, slot);
}

// ---------- Used by other modules ----------

// req 81: how many of this schedule's slot-change requests are still waiting for an answer
export async function countPendingSlotChanges(scheduleId) {
  return SlotChangeRequest.countDocuments({ scheduleId, status: 'Pending' });
}
