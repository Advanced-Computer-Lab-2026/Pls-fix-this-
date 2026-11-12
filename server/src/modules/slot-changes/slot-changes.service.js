// Service: loads data, applies the rules, throws errors (slot-change requests, reqs 40-42)
import { SlotChangeRequest } from './slot-changes.model.js';
import { slotChangeBlockers } from './slot-changes.rules.js';
// Other modules are used only through their services (guide convention 2)
import { findLatestSchedule, scheduleHasSlot } from '../schedules/schedules.service.js';
import { findSlotsByIds } from '../courseOfferings/courseOfferings.service.js';
import { assertBeforeDeadline } from '../academicTerms/academicTerms.service.js';
import { findUserById } from '../users/users.service.js';
import { NotFoundError, ForbiddenError, ConflictError } from '../../core/errors/AppError.js';
// req 43 (Advisor / Coordinator list)
import { seesAllSlotChanges } from './slot-changes.rules.js';
import { findStudents } from '../users/users.service.js';

// A request as the student sees it, with the slot it is about
function toRequestView(request, slot) {
  return {
    requestId: request._id,
    status: request.status,
    course: slot?.course ? { code: slot.course.code, name: slot.course.name } : null,
    componentType: request.componentType,
    currentSlot: slot
      ? { slotId: slot._id, type: slot.type, groupNumber: slot.groupNumber, day: slot.day,
          startTime: slot.startTime, endTime: slot.endTime, room: slot.room }
      : { slotId: request.currentSlotId, removed: true },
    preferenceNote: request.preferenceNote ?? '',
    createdAt: request.createdAt,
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

// ---------- Used by other modules ----------

// req 81: how many of this schedule's slot-change requests are still waiting for an answer
export async function countPendingSlotChanges(scheduleId) {
  return SlotChangeRequest.countDocuments({ scheduleId, status: 'Pending' });
}
