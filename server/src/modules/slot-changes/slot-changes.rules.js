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
