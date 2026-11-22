// Rules: pure business functions with no database access (slot-change requests, reqs 40-47)
import { escapeRegex } from '../../core/utils/escapeRegex.js';
// req 47: two meetings clash when they share a day and their times overlap
import { timesOverlap } from '../../core/utils/time.js';

// Team 2's workflow status reads 'Pending' (student_list workflowContext.service.js)
export const SLOT_CHANGE_STATUSES = ['Pending', 'Approved', 'Rejected', 'Withdrawn'];

// What part of a course the request is about: the type of the slot being changed (Team 3's slot types)
export const COMPONENT_TYPES = ['Lecture', 'Tutorial', 'Lab'];

// Longest preference note a student may write
export const MAX_NOTE_LENGTH = 500;

// req 40 — why this student can't request a change of this slot now; [] when they can.
// facts: { slotInSchedule, alreadyPending } (the advising deadline is checked by Team 3's helper)
export function slotChangeBlockers(schedule, facts = {}) {
  // Wrong kind of schedule or wrong status: the other checks don't matter, so this is the only reason
  if (schedule.studentType !== 'advising') {
    return ['Only advising students can request slot changes'];
  }
  if (schedule.status !== 'Ready for Student Review') {
    return [`Slot changes can only be requested while your schedule is Ready for Student Review; it is ${schedule.status}`];
  }

  const reasons = [];
  if (!facts.slotInSchedule) {
    reasons.push('This slot is not in your schedule');
  }
  if (facts.alreadyPending) {
    reasons.push('You already have a pending request for this slot; wait for the answer or withdraw it');
  }
  return reasons;
}

// req 42 — only a pending request can be withdrawn (approved, rejected or withdrawn ones cannot)
export const canWithdrawSlotChange = (request) => request.status === 'Pending';

// req 43 — a Coordinator sees every advising student's request; an Advisor only the requests of the
// advising students assigned to them
export const seesAllSlotChanges = (role) => role === 'coordinator';

// req 46 — may this Advisor or Coordinator open one request? The same people who see it in the
// list (req 43): a Coordinator always; an Advisor only for a student currently assigned to them.
// student.advisorId may be populated ({ _id, ... }) or a bare id.
export function canViewSlotChange(viewer, student) {
  if (seesAllSlotChanges(viewer.role)) return true;
  const advisorId = student?.advisorId?._id ?? student?.advisorId;
  return viewer.role === 'advisor' && advisorId != null && String(advisorId) === String(viewer.id);
}

// --- Reqs 44-45: search and filter the Advisor / Coordinator list ---

// req 44 — search text matched literally (any case) anywhere in a student ID or name
export const textPattern = (text) => new RegExp(escapeRegex(text.trim()), 'i');

// req 44 — search text matched anywhere in a course code, ignoring case and spaces
// ("csen4" and "CSEN 4" both match "CSEN 401")
export const codePattern = (text) =>
  new RegExp(text.replace(/\s+/g, '').split('').map(escapeRegex).join('\\s*'), 'i');

// req 45 — the submission-date range for createdAt. Both ends are included: a date with no time
// ("2026-11-13", read as midnight) covers that whole day. null when neither end is given.
export function submissionDateRange(from, to) {
  if (!from && !to) return null;
  const range = {};
  if (from) range.$gte = new Date(from);
  if (to) {
    const end = new Date(to);
    const midnight = end.getUTCHours() === 0 && end.getUTCMinutes() === 0 && end.getUTCSeconds() === 0 && end.getUTCMilliseconds() === 0;
    if (midnight) range.$lt = new Date(end.getTime() + 24 * 60 * 60 * 1000);
    else range.$lte = end;
  }
  return range;
}

// reqs 43-45 — the database filter for the list; every part narrows it (AND). Pure.
//   status, termId: exact; from, to: the submission dates;
//   studentScopes: lists of student ids the request's student must be in (the Advisor's own
//     students, req 43; the chosen Advisor's students, req 45);
//   search: { studentIds, courseIds } — the student OR the course matched the search text (req 44);
//   courseIds: the chosen course (req 45; deleted courses keep their old requests).
export function buildListFilter({ status, termId, from, to, studentScopes = [], search = null, courseIds = null }) {
  const conditions = [];
  if (status) conditions.push({ status });
  if (termId) conditions.push({ termId });
  for (const ids of studentScopes) conditions.push({ student: { $in: ids } });
  if (search) conditions.push({ $or: [{ student: { $in: search.studentIds } }, { courseId: { $in: search.courseIds } }] });
  if (courseIds) conditions.push({ courseId: { $in: courseIds } });
  const dates = submissionDateRange(from, to);
  if (dates) conditions.push({ createdAt: dates });
  return conditions.length ? { $and: conditions } : {};
}

// --- Req 47: compare the current slot with the alternatives ---

const DAY_ORDER = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'];

// "CSEN 401 Tutorial 3 (Sun 10:00-11:30)"
const meetingLabel = (s) =>
  `${s.courseCode ?? s.course?.code ?? ''} ${s.type} ${s.groupNumber} (${s.day} ${s.startTime}-${s.endTime})`.trim();

// A lecture is shared by every major of the offering; a tutorial or lab section is for one major
// (a section saved without a major is open to any)
const isSectionForMajor = (slot, major) => slot.type === 'Lecture' || !slot.major || slot.major === major;

// Seats left, computed (never stored): maxCapacity - assignedCount
const seatsLeft = (slot) => slot.remainingCapacity ?? Math.max(0, slot.maxCapacity - (slot.assignedCount ?? 0));

// One slot as the comparison shows it
function slotFacts(slot) {
  const remainingCapacity = seatsLeft(slot);
  return {
    slotId: slot._id,
    type: slot.type,
    groupNumber: slot.groupNumber,
    lectureGroup: slot.lectureGroup ?? null,
    major: slot.major ?? null,
    day: slot.day,
    startTime: slot.startTime,
    endTime: slot.endTime,
    room: slot.room,
    instructor: slot.instructor?.name ?? null,
    maxCapacity: slot.maxCapacity,
    remainingCapacity,
    full: remainingCapacity <= 0,
  };
}

// req 47 — the student's current slot next to every alternative for it. Pure.
//   current: the slot being changed (populated, with remainingCapacity);
//   candidates: the slots of the same course and type in the term's published offerings;
//   scheduleSlots: the student's schedule ({ slotId, courseCode, type, groupNumber, day, startTime, endTime });
//   major: the student's (other majors' tutorial/lab sections are left out);
//   lectureGroup: the student's lecture group number in this course, or null.
// An alternative's clashes are with the schedule as it would be after the change: the current slot
// is left out, since the student gives it up. Slots already in the schedule (e.g. the same group's
// other meeting) are not alternatives. Listed usable first (a free seat and no clash), then by most
// seats left, then in week order.
// Returns { current, alternatives: [{ ...facts, clashes, sameLectureGroup, usable }], summary }.
export function compareAlternatives({ current, candidates, scheduleSlots = [], major, lectureGroup = null }) {
  const currentId = String(current._id);
  const inSchedule = new Set(scheduleSlots.map((s) => String(s.slotId)));
  const staying = scheduleSlots.filter((s) => String(s.slotId) !== currentId);

  const alternatives = candidates
    .filter((slot) => String(slot._id) !== currentId && !inSchedule.has(String(slot._id)))
    .filter((slot) => slot.type === current.type && isSectionForMajor(slot, major))
    .map((slot) => {
      const facts = slotFacts(slot);
      const clashes = staying.filter((s) => timesOverlap(slot, s)).map(meetingLabel);
      return {
        ...facts,
        clashes,
        // Tutorials and labs belong to a lecture group; one under the student's own is the natural fit
        sameLectureGroup: slot.type === 'Lecture' || lectureGroup == null ? null : slot.lectureGroup === lectureGroup,
        usable: !facts.full && clashes.length === 0,
      };
    })
    .sort(
      (a, b) =>
        Number(b.usable) - Number(a.usable) ||
        b.remainingCapacity - a.remainingCapacity ||
        DAY_ORDER.indexOf(a.day) - DAY_ORDER.indexOf(b.day) ||
        a.startTime.localeCompare(b.startTime)
    );

  return {
    current: slotFacts(current),
    alternatives,
    summary: {
      alternatives: alternatives.length,
      usable: alternatives.filter((a) => a.usable).length,
      full: alternatives.filter((a) => a.full).length,
      clashing: alternatives.filter((a) => a.clashes.length).length,
    },
  };
}

// --- Req 48: approve or reject a request ---

// What an Advisor or Coordinator may answer
export const DECISIONS = ['Approved', 'Rejected'];

// While the student's schedule is in this status, requests can be answered: it stays there afterwards
// until every request is resolved and the schedule is processed (req 81)
export const ANSWERABLE_SCHEDULE_STATUS = 'Ready for Student Review';

// req 48 — may this request be answered this way? Pure.
//   request: { status }; schedule: { status } or null; decision: 'Approved' | 'Rejected';
//   approvedSlotId: the chosen replacement (approvals only);
//   comparison: req 47's compareAlternatives result (approvals only).
// Returns { problems (400: a wrong choice), conflicts (409: the state doesn't allow it now), chosen }.
export function checkDecision({ request, schedule, decision, approvedSlotId, comparison }) {
  const problems = [];
  const conflicts = [];

  if (request.status !== 'Pending') {
    conflicts.push(`This request is ${request.status}; only a pending request can be answered`);
    return { problems, conflicts, chosen: null };
  }
  if (decision === 'Rejected') return { problems, conflicts, chosen: null };

  // An approval changes the schedule, so it must still be the one the student is reviewing
  if (!schedule) conflicts.push('The student no longer has a schedule in this term');
  else if (schedule.status !== ANSWERABLE_SCHEDULE_STATUS) {
    conflicts.push(`The schedule is ${schedule.status}; slots can only be changed while it is ${ANSWERABLE_SCHEDULE_STATUS}`);
  }

  // The replacement must be one of the alternatives, with a free seat and no clash
  const chosen = comparison?.alternatives.find((a) => String(a.slotId) === String(approvedSlotId)) ?? null;
  if (!chosen) {
    problems.push('The replacement must be another slot of the same course and type that the student can attend');
  } else {
    const name = `${chosen.type} ${chosen.groupNumber} (${chosen.day} ${chosen.startTime}-${chosen.endTime})`;
    if (chosen.full) conflicts.push(`${name} is full`);
    if (chosen.clashes.length) conflicts.push(`${name} overlaps ${chosen.clashes.join(', ')}`);
  }
  return { problems, conflicts, chosen };
}

// req 48 — what the student is told about the answer
export function decisionNotification({ decision, courseCode, componentType, chosen, responseNote }) {
  const part = `${courseCode ?? 'your'} ${String(componentType).toLowerCase()}`;
  const note = responseNote ? ` Note: ${responseNote}` : '';
  if (decision === 'Approved') {
    const slot = chosen ? `${chosen.type} ${chosen.groupNumber} on ${chosen.day} ${chosen.startTime}-${chosen.endTime}` : 'a new slot';
    return { title: 'Slot change approved', message: `Your ${part} slot was changed to ${slot}.${note}` };
  }
  return { title: 'Slot change rejected', message: `Your request to change your ${part} slot was rejected.${note}` };
}
