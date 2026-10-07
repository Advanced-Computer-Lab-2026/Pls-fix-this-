// Rules: pure business functions with no database access
// Same input always gives the same output. No await, no req/res.
// Only pure helpers are imported (time maths from core/utils).
import { toMinutes, timesOverlap } from '../../core/utils/time.js';

// Allowed values, shared with the models and validation so they are written once
export const SLOT_TYPES = ['Lecture', 'Tutorial', 'Lab'];
export const DAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu']; // GUC teaching days
export const OFFERING_STATUSES = ['draft', 'published']; // created as draft; Team 4 publishes

// Which course hours field each slot type needs (course: lectureHours, tutorialHours, labHours)
const HOURS_FIELD = { Lecture: 'lectureHours', Tutorial: 'tutorialHours', Lab: 'labHours' };

// Remaining capacity is always computed, never stored
export function calcRemainingCapacity({ maxCapacity, assignedCount = 0 }) {
  return maxCapacity - assignedCount;
}

// Terms have "Summer Round 1" and "Summer Round 2"; courses just say "Summer"
export function toCourseSeason(termSeason) {
  return termSeason.startsWith('Summer') ? 'Summer' : termSeason;
}

// Is the course normally offered in this term's season?
export function isOfferedInSeason(course, termSeason) {
  return course.offeringSeasons.includes(toCourseSeason(termSeason));
}

// "Lecture 1 (Sat 08:30-10:00, H14)", with the course code first when known
export function describeSlot(slot) {
  const code = slot.course?.code ? `${slot.course.code} ` : '';
  return `${code}${slot.type} ${slot.groupNumber} (${slot.day} ${slot.startTime}-${slot.endTime}, ${slot.room})`;
}

// Two slots clash if their times overlap and they use the same room or the same instructor
// (a resource clash; Team 4 checks student-timetable clashes separately)
export function hasClash(a, b) {
  if (!timesOverlap(a, b)) return false;
  const sameRoom = a.room === b.room;
  const sameInstructor = a.instructor != null && b.instructor != null && String(a.instructor) === String(b.instructor);
  return sameRoom || sameInstructor;
}

// Returns every clashing pair as { slot, other }
// - findSlotClashes(slots)         compares the slots with each other
// - findSlotClashes(slots, others) compares each slot with every slot in others
export function findSlotClashes(slots, others) {
  const clashes = [];
  slots.forEach((slot, i) => {
    const candidates = others ?? slots.slice(i + 1);
    for (const other of candidates) {
      if (hasClash(slot, other)) clashes.push({ slot, other });
    }
  });
  return clashes;
}

// "CSEN 401 Lab 7 (...) clashes with MATH 103 Lecture 1 (...): same room C7.203"
export function describeClash({ slot, other }) {
  const reason = slot.room === other.room ? `same room ${slot.room}` : 'same instructor';
  return `${describeSlot(slot)} clashes with ${describeSlot(other)}: ${reason}`;
}

// Returns the ids that were requested but not found in the database
export function findMissingIds(requested, found) {
  const foundSet = new Set(found.map(String));
  return requested.filter((id) => !foundSet.has(String(id)));
}

// Checks one slot on its own; used by create (every slot) and update (the edited slot)
// Returns a list of broken rules; an empty list means the slot is valid
export function checkSlot(slot, instructorIds) {
  const problems = [];

  // A slot must end after it starts
  if (toMinutes(slot.startTime) >= toMinutes(slot.endTime)) {
    problems.push(`${describeSlot(slot)}: start time must be before end time`);
  }

  // A slot's instructor must be one of the offering's instructors
  if (slot.instructor != null && !instructorIds.map(String).includes(String(slot.instructor))) {
    problems.push(`${describeSlot(slot)}: its instructor is not one of the offering's instructors`);
  }

  return problems;
}

// Checks a new offering against the university rules
// Returns a list of broken rules; an empty list means the offering is valid
export function checkNewOffering({ course, instructorIds, slots }) {
  const problems = [];
  const seenGroups = new Set();

  for (const slot of slots) {
    problems.push(...checkSlot(slot, instructorIds));

    // Each group number is used once per type (one Lecture 1, one Tutorial 7, ...)
    const group = `${slot.type} ${slot.groupNumber}`;
    if (seenGroups.has(group)) problems.push(`${group} is listed more than once`);
    seenGroups.add(group);
  }

  // Slot types must match the course's hours: a course with lab hours needs lab slots,
  // and a course with no lab hours cannot have any
  for (const type of SLOT_TYPES) {
    const needsType = course[HOURS_FIELD[type]] > 0;
    const hasType = slots.some((slot) => slot.type === type);
    const label = type.toLowerCase();
    if (needsType && !hasType) problems.push(`${course.code} has ${label} hours, so it needs at least one ${type} slot`);
    if (!needsType && hasType) problems.push(`${course.code} has no ${label} hours, so it cannot have ${type} slots`);
  }

  // The new slots cannot clash with each other
  problems.push(...findSlotClashes(slots).map(describeClash));

  return problems;
}
