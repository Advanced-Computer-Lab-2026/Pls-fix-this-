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

// How many groups of each type an offering has, e.g. { Lecture: 2, Tutorial: 14, Lab: 14 }
// Counts groups, not meetings: Lecture 1 meeting on Sat and Mon is still 1 lecture group
export function countGroupsByType(slots) {
  const counts = Object.fromEntries(SLOT_TYPES.map((type) => [type, new Set()]));
  for (const slot of slots) counts[slot.type].add(slot.groupNumber);
  return Object.fromEntries(SLOT_TYPES.map((type) => [type, counts[type].size]));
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

// A group (e.g. Lecture 1) can meet several times a week: one slot per meeting.
// Returns the slots grouped by "Type number", e.g. { 'Lecture 1': [slot, slot], 'Tutorial 3': [slot] }
function groupMeetings(slots) {
  const groups = {};
  for (const slot of slots) {
    const key = `${slot.type} ${slot.groupNumber}`;
    (groups[key] ??= []).push(slot);
  }
  return groups;
}

// Two meetings of the same group can't overlap (this also catches the same meeting listed twice)
function checkGroupMeetings(slots) {
  const problems = [];
  for (const [group, meetings] of Object.entries(groupMeetings(slots))) {
    meetings.forEach((meeting, i) => {
      for (const other of meetings.slice(i + 1)) {
        if (timesOverlap(meeting, other)) {
          problems.push(`${group} has overlapping meetings: ${describeSlot(meeting)} and ${describeSlot(other)}`);
        }
      }
    });
  }
  return problems;
}

// Tutorials and labs belong to a lecture group (lectureGroup = that lecture's groupNumber)
// - if the offering has lectures, every tutorial/lab must name an existing lecture group
// - if the course has no lectures, lectureGroup must be left out
// - a tutorial/lab can't overlap its own lecture group's meetings (its students attend both),
//   but it may run at the same time as another lecture group's meetings
function checkLectureGroups(course, slots) {
  const problems = [];
  const lectures = slots.filter((slot) => slot.type === 'Lecture');
  const lectureGroups = new Set(lectures.map((lecture) => lecture.groupNumber));

  for (const slot of slots.filter((s) => s.type !== 'Lecture')) {
    if (!lectures.length) {
      if (slot.lectureGroup != null) {
        problems.push(`${describeSlot(slot)}: ${course.code} has no lectures, so lectureGroup must be left out`);
      }
      continue;
    }
    if (slot.lectureGroup == null) {
      problems.push(`${describeSlot(slot)}: needs a lectureGroup (the lecture group it belongs to)`);
      continue;
    }
    if (!lectureGroups.has(slot.lectureGroup)) {
      problems.push(`${describeSlot(slot)}: lecture group ${slot.lectureGroup} doesn't exist in this offering`);
      continue;
    }
    for (const lecture of lectures.filter((l) => l.groupNumber === slot.lectureGroup)) {
      if (timesOverlap(slot, lecture)) {
        problems.push(`${describeSlot(slot)} overlaps its own lecture ${describeSlot(lecture)}`);
      }
    }
  }
  return problems;
}

// Checks a new offering against the university rules
// Returns a list of broken rules; an empty list means the offering is valid
export function checkNewOffering({ course, instructorIds, slots }) {
  const problems = [];

  for (const slot of slots) {
    problems.push(...checkSlot(slot, instructorIds));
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

  problems.push(...checkGroupMeetings(slots));
  problems.push(...checkLectureGroups(course, slots));

  // The new slots cannot clash with each other (same room or instructor)
  problems.push(...findSlotClashes(slots).map(describeClash));

  return problems;
}

// Allowed but unusual: a group's meetings per week don't match the course's hours
// (2 hours = 1 meeting, so 4 lecture hours usually means 2 lectures a week; odd hours round up)
// Returns a list of warnings
export function checkMeetingCounts(course, slots) {
  const warnings = [];
  for (const [group, meetings] of Object.entries(groupMeetings(slots))) {
    const type = meetings[0].type;
    const hours = course[HOURS_FIELD[type]];
    const expected = Math.ceil(hours / 2);
    if (hours > 0 && meetings.length !== expected) {
      warnings.push(
        `${course.code} ${group} meets ${meetings.length} time(s) a week; ${hours} ${type.toLowerCase()} hours usually means ${expected}`
      );
    }
  }
  return warnings;
}
