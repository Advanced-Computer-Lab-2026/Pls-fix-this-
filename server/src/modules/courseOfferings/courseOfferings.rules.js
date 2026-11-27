// Rules: pure business functions with no database access
// Same input always gives the same output. No await, no req/res.
// Only pure helpers are imported (time maths from core/utils).
import { timesOverlap } from '../../core/utils/time.js';

// Allowed values, shared with the models and validation so they are written once
export const SLOT_TYPES = ['Lecture', 'Tutorial', 'Lab'];
export const DAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu']; // GUC teaching days
export const OFFERING_STATUSES = ['draft', 'published']; // created as draft; Team 4 publishes

// The 5 standard GUC slots of a teaching day; every session uses exactly one of them.
// Other modules (e.g. Team 4's free periods) should import this list rather than keep their own.
export const GUC_SLOTS = [
  { number: 1, startTime: '08:15', endTime: '09:45' },
  { number: 2, startTime: '10:00', endTime: '11:30' },
  { number: 3, startTime: '11:45', endTime: '13:15' },
  { number: 4, startTime: '13:45', endTime: '15:15' },
  { number: 5, startTime: '15:45', endTime: '17:15' },
];
const GUC_SLOT_LIST = GUC_SLOTS.map((s) => `${s.startTime}-${s.endTime}`).join(', ');

// True if the slot's start and end times are exactly one of the GUC slots
export function isGucSlot({ startTime, endTime }) {
  return GUC_SLOTS.some((s) => s.startTime === startTime && s.endTime === endTime);
}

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

  // Sessions use the standard GUC slots only
  if (!isGucSlot(slot)) {
    problems.push(`${describeSlot(slot)}: times must be one of the GUC slots (${GUC_SLOT_LIST})`);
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

// Tutorial 3 and Lab 3 are the same students (group 3), so they can't overlap either
function checkGroupAcrossTypes(slots) {
  const problems = [];
  const groups = slots.filter((s) => s.type !== 'Lecture');
  groups.forEach((slot, i) => {
    for (const other of groups.slice(i + 1)) {
      if (other.type !== slot.type && other.groupNumber === slot.groupNumber && timesOverlap(slot, other)) {
        problems.push(
          `${describeSlot(slot)} overlaps ${describeSlot(other)}: both have group ${slot.groupNumber}'s students`
        );
      }
    }
  });
  return problems;
}

// Tutorials and labs belong to a lecture group (lectureGroup is required on them; validation checks that)
// - if the offering has lectures, lectureGroup must be one of its lecture groups
//   (Team 4's templates match it against the course's lecture in the parent lecture group)
// - if the course has no lectures (lab-only, tutorial-only), it's just the student lecture group number
// - a tutorial/lab can't overlap its own lecture group's meetings (its students attend both),
//   but it may run at the same time as another lecture group's meetings
function checkLectureGroups(course, slots) {
  const problems = [];

  // A tutorial/lab group belongs to one lecture group: Tutorial 3 and Lab 3 (and every meeting
  // of them) must name the same lectureGroup
  const lectureOf = new Map();
  const reported = new Set();
  for (const slot of slots.filter((s) => s.type !== 'Lecture')) {
    const previous = lectureOf.get(slot.groupNumber);
    if (previous !== undefined && previous !== slot.lectureGroup && !reported.has(slot.groupNumber)) {
      problems.push(
        `Group ${slot.groupNumber} is in lecture group ${previous} and ${slot.lectureGroup}: ` +
          'all its tutorials and labs must belong to the same lecture group'
      );
      reported.add(slot.groupNumber);
    }
    lectureOf.set(slot.groupNumber, slot.lectureGroup);
  }

  const lectures = slots.filter((slot) => slot.type === 'Lecture');
  if (!lectures.length) return problems;
  const lectureGroups = new Set(lectures.map((lecture) => lecture.groupNumber));

  for (const slot of slots.filter((s) => s.type !== 'Lecture')) {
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
  problems.push(...checkGroupAcrossTypes(slots));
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
      // e.g. "AS 102 Tutorial 1 meets 2 times a week, but 2 tutorial hours usually means 1 meeting a week."
      const times = meetings.length === 1 ? 'time' : 'times';
      const usual = expected === 1 ? 'meeting' : 'meetings';
      warnings.push(
        `${course.code} ${group} meets ${meetings.length} ${times} a week, but ${hours} ${type.toLowerCase()} hours usually means ${expected} ${usual} a week.`
      );
    }
  }
  return warnings;
}

// --- Study groups (create offering) ---
// At GUC, within one term and one semester, a tutorial/lab group number is unique across majors
// (e.g. CSEN T1-T10, DMET T11-T12) and always means the same students in every course. So:
// - the tutorial/lab group number identifies the students; a lecture "has" the students of the
//   tutorial/lab groups that belong to it (their lectureGroup). Lecture numbers only matter inside
//   one course (DMET's lectures also start at 1).
// - every core offering of a study group has the same groups, split into lectures the same way
// - nothing two of those groups' students attend may overlap, across courses
// Electives are the exception: not every student takes them, so they may have fewer groups and
// may overlap; the system only warns about them instead of blocking.

// One study group, as stored on the offering for the "one offering per study group" index: "CSEN-4"
export const groupKey = ({ major, semester }) => `${major}-${semester}`;

// The study groups two lists have in common, e.g. ['CSEN semester 4']
export function sharedEligibleGroups(groupsA, groupsB) {
  return groupsA
    .filter((a) => groupsB.some((b) => b.major === a.major && b.semester === a.semester))
    .map((g) => `${g.major} semester ${g.semester}`);
}

// The majors a course is given to (its catalogue's recommendedFor); empty = not limited
export const courseMajors = (course) => [...new Set((course?.recommendedFor ?? []).map((r) => r.major))];

// An offering is only for the majors its course is given to: a CSEN-only course can't be offered to
// DMET, and the other way round. A course with no majors listed is not limited.
export function checkGroupsMatchCourse(course, eligibleGroups) {
  const allowed = courseMajors(course);
  if (!allowed.length) return [];
  const wrong = [...new Set(eligibleGroups.map((g) => g.major).filter((m) => !allowed.includes(m)))];
  return wrong.length
    ? [`${course.code} is not given to ${wrong.join(' or ')} (only ${allowed.join(' and ')}), so it can't be offered to ${wrong.length === 1 ? 'it' : 'them'}`]
    : [];
}

// One offering serves one semester (group numbers restart each semester); a course taken in
// different semesters by different majors (DMET 502: DMET 5, CSEN 7) gets one offering per semester
export function checkEligibleGroups(eligibleGroups) {
  const semesters = [...new Set(eligibleGroups.map((g) => g.semester))];
  return semesters.length > 1
    ? [
        `All eligible groups of one offering must be in the same semester (got semesters ${semesters.join(', ')}). ` +
          'Create a separate offering for each semester',
      ]
    : [];
}

export const isElective = (course) => course.courseType === 'elective';

// [1, 2, 3, 5, 7, 8] -> "1-3, 5, 7-8"
export function formatGroups(numbers) {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const ranges = [];
  for (const n of sorted) {
    const last = ranges[ranges.length - 1];
    if (last && n === last[1] + 1) last[1] = n;
    else ranges.push([n, n]);
  }
  return ranges.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(', ');
}

const tutorialsAndLabs = (slots) => slots.filter((s) => s.type !== 'Lecture');

// The tutorial/lab group numbers of an offering, sorted
export function groupNumbersOf(slots) {
  return [...new Set(tutorialsAndLabs(slots).map((s) => s.groupNumber))].sort((a, b) => a - b);
}

// How an offering splits its tutorial/lab groups into lectures, ignoring the lecture numbers:
// e.g. [[1, 2, 3, 4, 5], [6, 7, 8, 9, 10]]. only: limit to these group numbers
function lectureSplit(slots, only) {
  const byLecture = new Map();
  for (const slot of tutorialsAndLabs(slots)) {
    if (only && !only.includes(slot.groupNumber)) continue;
    if (!byLecture.has(slot.lectureGroup)) byLecture.set(slot.lectureGroup, new Set());
    byLecture.get(slot.lectureGroup).add(slot.groupNumber);
  }
  return [...byLecture.values()].map((set) => [...set].sort((a, b) => a - b)).sort((a, b) => a[0] - b[0]);
}
const splitText = (split) => split.map((groups) => `{${formatGroups(groups)}}`).join(' ');
const sameList = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const minus = (a, b) => a.filter((x) => !b.includes(x));
const isSubset = (a, b) => a.every((x) => b.includes(x));
const studyLabel = (o) => `${o.majors.join(' + ')} semester ${o.semester}`;

// Checks that a new offering has the same group structure as the core offerings already created
// for its study group(s) in this term and semester. Lecture-only courses have no groups to compare.
// offering / existing: { code, courseType, majors: ['CSEN'], semester, slots }, existing oldest first.
// Returns a list of problems (errors for core courses; the service turns them into warnings for electives).
export function checkStudyGroupStructure(offering, existing) {
  const problems = [];
  const mine = groupNumbersOf(offering.slots);
  if (!mine.length) return problems;

  // References: core offerings that have tutorial/lab groups (electives may legitimately differ)
  const refs = existing.filter((o) => !isElective(o) && groupNumbersOf(o.slots).length);
  const split = (o, only) => lectureSplit(o.slots, only);

  // 1. Offerings for exactly the same study groups have exactly the same groups and lecture split
  const same = refs.find((o) => sameList(o.majors, offering.majors));
  if (same) {
    const theirs = groupNumbersOf(same.slots);
    const missing = minus(theirs, mine);
    const extra = minus(mine, theirs);
    if (missing.length || extra.length) {
      problems.push(
        `${offering.code} must have the same tutorial/lab groups as ${studyLabel(same)} (set by ${same.code}): ` +
          `${formatGroups(theirs)}.${missing.length ? ` Missing: ${formatGroups(missing)}.` : ''}` +
          `${extra.length ? ` Not in ${studyLabel(same)}: ${formatGroups(extra)}.` : ''}`
      );
    } else if (!sameList(split(offering), split(same))) {
      problems.push(
        `In ${studyLabel(same)} (set by ${same.code}) the groups share lectures as ${splitText(split(same))}; ` +
          `${offering.code} groups them as ${splitText(split(offering))}`
      );
    }
  }

  // 2. Different majors never share a group number in the same semester
  for (const other of refs.filter((o) => o.majors.every((m) => !offering.majors.includes(m)))) {
    const taken = mine.filter((n) => groupNumbersOf(other.slots).includes(n));
    if (taken.length) {
      problems.push(
        `Group(s) ${formatGroups(taken)} belong to ${studyLabel(other)} (set by ${other.code}), ` +
          `so they can't be used in an offering for ${studyLabel(offering)}`
      );
    }
  }

  // 3. A shared offering contains every group of each of its study groups (split the same way)
  for (const narrower of refs.filter((o) => o.majors.length < offering.majors.length && isSubset(o.majors, offering.majors))) {
    const theirs = groupNumbersOf(narrower.slots);
    const missing = minus(theirs, mine);
    if (missing.length) {
      problems.push(
        `${offering.code} is open to ${studyLabel(offering)}, so it needs every group of ${studyLabel(narrower)} ` +
          `(set by ${narrower.code}): missing ${formatGroups(missing)}`
      );
    } else if (!sameList(split(offering, theirs), split(narrower))) {
      problems.push(
        `In ${studyLabel(narrower)} (set by ${narrower.code}) the groups share lectures as ${splitText(split(narrower))}; ` +
          `${offering.code} groups them as ${splitText(split(offering, theirs))}`
      );
    }
  }

  // 4. A one-major offering uses part of a shared offering's groups (split the same way), and once
  //    the other majors' parts are known, exactly the rest
  for (const wider of refs.filter((o) => o.majors.length > offering.majors.length && isSubset(offering.majors, o.majors))) {
    const theirs = groupNumbersOf(wider.slots);
    const extra = minus(mine, theirs);
    if (extra.length) {
      problems.push(
        `${studyLabel(offering)}'s groups are part of ${studyLabel(wider)} (set by ${wider.code}), which has groups ` +
          `${formatGroups(theirs)}: ${formatGroups(extra)} aren't among them`
      );
      continue;
    }
    if (!sameList(split(wider, mine), split(offering))) {
      problems.push(
        `In ${studyLabel(wider)} (set by ${wider.code}) these groups share lectures as ${splitText(split(wider, mine))}; ` +
          `${offering.code} groups them as ${splitText(split(offering))}`
      );
    }
    const otherMajors = minus(wider.majors, offering.majors);
    const otherParts = otherMajors.map((m) => refs.find((o) => sameList(o.majors, [m])));
    if (otherParts.every(Boolean)) {
      const expected = minus(theirs, otherParts.flatMap((o) => groupNumbersOf(o.slots)));
      if (!sameList(mine, expected)) {
        problems.push(
          `${studyLabel(offering)} should have groups ${formatGroups(expected)}: the rest of ${studyLabel(wider)} ` +
            `(set by ${wider.code}) after the other majors' groups`
        );
      }
    }
  }

  return problems;
}

// The students (tutorial/lab group numbers) of each lecture group of an offering, as Map(lectureNumber -> [groups]).
// For a lecture-only course with one lecture group, it's every known group of its study groups
// (knownGroups); with several lecture groups and no tutorials/labs, it can't be told, so it's left out.
export function lectureCoverage(offering, knownGroups = []) {
  const cover = new Map();
  const lectureNumbers = [...new Set(offering.slots.filter((s) => s.type === 'Lecture').map((s) => s.groupNumber))];
  const groups = tutorialsAndLabs(offering.slots);
  if (groups.length) {
    for (const slot of groups) {
      if (!cover.has(slot.lectureGroup)) cover.set(slot.lectureGroup, new Set());
      cover.get(slot.lectureGroup).add(slot.groupNumber);
    }
  } else if (lectureNumbers.length === 1 && knownGroups.length) {
    cover.set(lectureNumbers[0], new Set(knownGroups));
  }
  return new Map([...cover].map(([n, set]) => [n, [...set]]));
}

// The groups of a study group known from core offerings for the same (or narrower) study groups
export function knownGroupsFor(offering, existing) {
  const sources = existing.filter((o) => !isElective(o) && isSubset(o.majors, offering.majors));
  return [...new Set(sources.flatMap((o) => groupNumbersOf(o.slots)))];
}

// True when a lecture-only offering has several lecture groups, so its students can't be told apart
export function hasUnknownLectureStudents(offering) {
  const lectureNumbers = new Set(offering.slots.filter((s) => s.type === 'Lecture').map((s) => s.groupNumber));
  return !tutorialsAndLabs(offering.slots).length && lectureNumbers.size > 1;
}

// Every pair of overlapping slots (one from the offering, one from another offering) that share students,
// as { slot, other, otherOffering, groups }. covers: Map(offering -> lectureCoverage)
export function findStudentClashes(offering, others, covers) {
  const studentsOf = (slot, cover) =>
    slot.type === 'Lecture' ? cover.get(slot.groupNumber) ?? [] : [slot.groupNumber];
  const clashes = [];
  for (const slot of offering.slots) {
    const mine = studentsOf(slot, covers.get(offering));
    if (!mine.length) continue;
    for (const other of others) {
      for (const otherSlot of other.slots) {
        if (!timesOverlap(slot, otherSlot)) continue;
        const shared = mine.filter((n) => studentsOf(otherSlot, covers.get(other)).includes(n));
        if (shared.length) clashes.push({ slot, other: otherSlot, otherOffering: other, groups: shared });
      }
    }
  }
  return clashes;
}

// "CSEN 502 Tutorial 1 (...) clashes with CSEN 501 Tutorial 1 (...): both have the students of group 1 (CSEN semester 5)"
export function describeStudentClash({ slot, other, groups }, offering) {
  return (
    `${describeSlot(slot)} clashes with ${describeSlot(other)}: both have the students of ` +
    `group(s) ${formatGroups(groups)} (${studyLabel(offering)})`
  );
}

// The same clash when an elective is involved: only a warning, with the reason
export function describeElectiveClash({ slot, other, groups }, offering) {
  return (
    `Elective clash, not blocked: ${describeSlot(slot)} overlaps ${describeSlot(other)}. Students of ` +
    `group(s) ${formatGroups(groups)} (${studyLabel(offering)}) who take the elective would have a clash; ` +
    'it is allowed because not every student takes electives'
  );
}

// A structure problem of an elective, turned into a warning with the reason
export function electiveStructureWarning(problem, code) {
  return (
    `Elective ${code}: ${problem.replace(/\.$/, '')}. Electives can have fewer or different groups because not every ` +
    'student takes them, so this is only a warning'
  );
}

// --- Delete a slot (req 26): study groups ---

// Deleting a tutorial/lab group's last meeting removes the group from the offering (tutorials and
// labs are independent: Lab 2 can go while Tutorial 2 stays, the group is still there).
// Not allowed while the course still has hours for that type and another core offering of the
// study group has the group, because every core offering of a study group keeps the same groups.
// otherCode: the code of such another offering (null if none); studyGroup: e.g. "CSEN + DMET semester 4".
// Returns the problem, or null when the slot may go.
export function checkGroupRemoval({ course, slot, remainingSlots, otherCode, studyGroup }) {
  if (slot.type === 'Lecture' || !otherCode) return null;
  if (course[HOURS_FIELD[slot.type]] === 0) return null; // the course no longer has this type at all
  const groupStays = remainingSlots.some((s) => s.type !== 'Lecture' && s.groupNumber === slot.groupNumber);
  if (groupStays) return null;
  const n = slot.groupNumber;
  return (
    `Cannot delete ${describeSlot(slot)}: group ${n} would have no tutorial or lab left in ${course.code}, ` +
    `but group ${n} is part of ${studyGroup} (it is in ${otherCode}). Every core offering of a study group ` +
    'keeps the same groups, so delete the whole offering instead'
  );
}

// An extra weekly meeting: the course's hours now call for fewer meetings than this tutorial/lab
// group has (e.g. lab hours 4 -> 2: Lab 1 meets twice, once is enough), and the group keeps enough.
// Deleting it only lowers how often the group meets, so it is allowed even with students assigned
// (they keep the group's other meeting). See deleteSlot: needs Team 4 to remove it from schedules.
export function isExtraMeeting(course, slot, remainingSlots) {
  if (slot.type === 'Lecture') return false;
  const hours = course[HOURS_FIELD[slot.type]];
  const expected = Math.ceil(hours / 2);
  const left = remainingSlots.filter((s) => s.type === slot.type && s.groupNumber === slot.groupNumber).length;
  return hours > 0 && left >= expected && left + 1 > expected;
}

// --- Delete a slot (req 26) ---
// Can this slot be removed without leaving the offering in a state create would reject?
// remainingSlots: the offering's other slots. Returns a list of problems; empty means it can go.
export function checkSlotRemoval(course, slot, remainingSlots) {
  const problems = [];

  // The last slot of a type the course needs (e.g. its last lab when it has lab hours)
  const hours = course[HOURS_FIELD[slot.type]];
  const label = slot.type.toLowerCase();
  if (hours > 0 && !remainingSlots.some((s) => s.type === slot.type)) {
    problems.push(
      `Cannot delete ${describeSlot(slot)}: ${course.code} has ${hours} ${label} hours, so its offering needs ` +
        `at least one ${slot.type} slot. Update the course's ${label} hours to 0 first, or delete the whole offering`
    );
  }

  // The last meeting of a lecture group that tutorials/labs still belong to
  const lastOfItsGroup = !remainingSlots.some((s) => s.type === 'Lecture' && s.groupNumber === slot.groupNumber);
  if (slot.type === 'Lecture' && lastOfItsGroup) {
    const dependants = remainingSlots.filter((s) => s.type !== 'Lecture' && s.lectureGroup === slot.groupNumber);
    if (dependants.length) {
      problems.push(
        `Cannot delete ${describeSlot(slot)}: it is the last meeting of lecture group ${slot.groupNumber}, and ` +
          `${dependants.map(describeSlot).join(', ')} ${dependants.length === 1 ? 'belongs' : 'belong'} to it. ` +
          'Delete or move those first'
      );
    }
  }

  return problems;
}

// --- Adjusting an offering to its course's hours (e.g. after the hours change) ---
// 2 hours = 1 weekly meeting (odd hours round up). These say what each group needs, which
// extra meetings the automatic option removes, and which times a new meeting could use.

const expectedMeetings = (course, type) => Math.ceil(course[HOURS_FIELD[type]] / 2);

// What each group of the offering needs to match the course's hours:
// [{ type, groupNumber, lectureGroup, meetings, expected, change: 'add' | 'remove', count }]
// Includes groups of a type the offering doesn't have yet (e.g. tutorial hours went from 0 to 2:
// every tutorial/lab group number needs a tutorial), using the groups the offering already has.
export function findMeetingChanges(course, slots) {
  const changes = [];
  const lectureOf = new Map(); // tutorial/lab group number -> its lecture group
  for (const slot of slots.filter((s) => s.type !== 'Lecture')) lectureOf.set(slot.groupNumber, slot.lectureGroup);

  // Groups that exist: too many or too few meetings
  for (const meetings of Object.values(groupMeetings(slots))) {
    const { type, groupNumber, lectureGroup } = meetings[0];
    const expected = expectedMeetings(course, type);
    if (meetings.length === expected) continue;
    const change = meetings.length > expected ? 'remove' : 'add';
    changes.push({ type, groupNumber, lectureGroup, meetings: meetings.length, expected, change, count: Math.abs(meetings.length - expected) });
  }

  // Types the course has hours for but the offering has no slots of yet
  for (const type of SLOT_TYPES) {
    const expected = expectedMeetings(course, type);
    if (!expected || slots.some((s) => s.type === type)) continue;
    const groups =
      type === 'Lecture'
        ? [...new Set(lectureOf.values())].map((n) => ({ groupNumber: n }))
        : [...lectureOf].map(([groupNumber, lectureGroup]) => ({ groupNumber, lectureGroup }));
    for (const group of groups) {
      changes.push({ type, ...group, meetings: 0, expected, change: 'add', count: expected });
    }
  }

  const order = (c) => `${SLOT_TYPES.indexOf(c.type)}-${String(c.groupNumber).padStart(3, '0')}`;
  return changes.sort((a, b) => order(a).localeCompare(order(b)));
}

// Week order: Sat first, Thu last; then by start time
const weekPosition = (slot) => `${DAYS.indexOf(slot.day)}-${slot.startTime}`;

// The automatic option for "fewer meetings": in each group of this type (or only groupNumber)
// that meets more often than the hours call for, keep the earliest meetings of the week and
// return the latest ones to remove.
export function pickMeetingsToRemove(course, slots, type, groupNumber) {
  const expected = expectedMeetings(course, type);
  const picked = [];
  for (const meetings of Object.values(groupMeetings(slots))) {
    const first = meetings[0];
    if (first.type !== type || (groupNumber != null && first.groupNumber !== groupNumber)) continue;
    if (meetings.length <= expected || expected === 0) continue; // hours 0: remove the type, not "extra" meetings
    const sorted = [...meetings].sort((a, b) => weekPosition(a).localeCompare(weekPosition(b)));
    picked.push(...sorted.slice(expected));
  }
  return picked;
}

// Every day x GUC slot a new meeting could use, before any checks
export function allGucTimes() {
  return DAYS.flatMap((day) => GUC_SLOTS.map(({ startTime, endTime }) => ({ day, startTime, endTime })));
}

// The problems a new slot adds to an offering: the create rules on (existing slots + the new one),
// minus the problems the offering already had without it
export function newSlotProblems({ course, instructorIds, slots, newSlot }) {
  const before = new Set(checkNewOffering({ course, instructorIds, slots }));
  return checkNewOffering({ course, instructorIds, slots: [...slots, newSlot] }).filter((p) => !before.has(p));
}

// The tutorial and lab sections one offering has that another offering of the same study group
// still lacks, so the administrator can bring every course to the same number of groups (a group
// added to one course is offered to the others). Not an error: only a list to work through.
// mySlots: this offering's slots; otherCourse / otherSlots: the other offering's course and slots.
// A type the other course has no hours for is never missing there.
export function findMissingGroups(mySlots, otherCourse, otherSlots) {
  const lectureGroupOf = new Map();
  const majorOf = new Map();
  for (const slot of mySlots) {
    if (slot.type !== 'Lecture' && !lectureGroupOf.has(slot.groupNumber)) lectureGroupOf.set(slot.groupNumber, slot.lectureGroup);
    if (slot.type !== 'Lecture' && slot.major) majorOf.set(slot.groupNumber, slot.major);
  }
  const has = (type, groupNumber) => otherSlots.some((s) => s.type === type && s.groupNumber === groupNumber);
  const missing = [];
  for (const [groupNumber, lectureGroup] of [...lectureGroupOf].sort((a, b) => a[0] - b[0])) {
    for (const type of ['Tutorial', 'Lab']) {
      if (otherCourse[HOURS_FIELD[type]] > 0 && !has(type, groupNumber)) {
        // major: the major the group is for here, so the same group can be added for the same major
        missing.push({ type, groupNumber, lectureGroup, ...(majorOf.has(groupNumber) ? { major: majorOf.get(groupNumber) } : {}) });
      }
    }
  }
  return missing;
}

// --- Which major a tutorial or lab section is for ---
// An offering open to CSEN and DMET has lectures both attend, but every tutorial and lab section is
// for one of them, decided here by the administrator (not by whichever template takes it first).
// slots: the offering's slots (plain objects); eligibleGroups: the offering's [{ major, semester }].
// Returns { slots, problems }: the slots with their major filled in where there is no choice
// (an offering for one major), and what is wrong otherwise.
export function assignSlotMajors(slots, eligibleGroups) {
  const majors = [...new Set(eligibleGroups.map((group) => group.major))];
  const problems = [];
  const filled = slots.map((slot) => {
    if (slot.type === 'Lecture') {
      if (slot.major) problems.push(`${describeSlot(slot)}: a lecture is shared by the majors and has no major of its own`);
      return slot;
    }
    const major = slot.major ?? (majors.length === 1 ? majors[0] : undefined);
    if (!major) {
      problems.push(`${describeSlot(slot)}: say which major this section is for (${majors.join(' or ')}); the offering is open to both`);
    } else if (!majors.includes(major)) {
      problems.push(`${describeSlot(slot)}: ${major} is not one of the offering's majors (${majors.join(', ')})`);
    }
    return major ? { ...slot, major } : slot;
  });

  // Every weekly meeting of a group is for the same major
  const majorOf = new Map();
  for (const slot of filled) {
    if (slot.type === 'Lecture' || !slot.major) continue;
    const key = `${slot.type} ${slot.groupNumber}`;
    if (majorOf.has(key) && majorOf.get(key) !== slot.major) {
      problems.push(`${key} is listed for ${majorOf.get(key)} and for ${slot.major}: all its meetings are for one major`);
    }
    majorOf.set(key, slot.major);
  }
  return { slots: filled, problems: [...new Set(problems)] };
}

// --- Req 24: duplicate the offerings of a previous term into a target term ---
// Copies are unpublished drafts. Only the offering's plan is copied (course, eligible groups,
// instructors, and each slot's group, day, time, room, instructor and maximum capacity); students,
// assigned counts, schedules, requests, publication status and history stay behind.

// The source must be another term that starts before the target (a "previous" term)
export function checkDuplicateTerms(source, target) {
  if (String(source._id) === String(target._id)) return ['The source and target terms must be different'];
  if (new Date(source.startDate) >= new Date(target.startDate)) {
    return [`The source term (${source.name}) must be a previous term: it must start before ${target.name}`];
  }
  return [];
}

// Which source offerings to copy and which to skip (never overwrite).
// sourceOfferings: plain offerings with course populated ({ _id, code, name, deletedAt });
// targetOfferings: the target term's offerings ({ course, eligibleGroups }).
// Skipped: the course was deleted from the catalogue, or the target term already has an offering
// of the course for one of the same study groups.
export function planOfferingCopies(sourceOfferings, targetOfferings, targetName) {
  const toCopy = [];
  const skipped = [];
  for (const offering of sourceOfferings) {
    const course = { code: offering.course.code, name: offering.course.name };
    const eligibleGroups = offering.eligibleGroups.map(({ major, semester }) => ({ major, semester }));
    if (offering.course.deletedAt) {
      skipped.push({ course, eligibleGroups, reason: `${course.code} was deleted from the catalogue` });
      continue;
    }
    const sameCourse = targetOfferings.filter((t) => String(t.course._id ?? t.course) === String(offering.course._id));
    const shared = sameCourse.flatMap((t) => sharedEligibleGroups(eligibleGroups, t.eligibleGroups));
    if (shared.length) {
      skipped.push({ course, eligibleGroups, reason: `${course.code} already has an offering for ${shared.join(', ')} in ${targetName}` });
      continue;
    }
    toCopy.push(offering);
  }
  return { toCopy, skipped };
}

// The fields of a slot that are copied. assignedCount is not (a copy starts with 0 students), and
// remaining capacity is never stored: it is computed from the copied maxCapacity.
const COPIED_SLOT_FIELDS = ['type', 'groupNumber', 'lectureGroup', 'major', 'day', 'startTime', 'endTime', 'room', 'instructor', 'maxCapacity'];
export function copySlotFields(slot) {
  const copy = {};
  for (const key of COPIED_SLOT_FIELDS) if (slot[key] != null) copy[key] = slot[key];
  return copy;
}

// Room or instructor conflicts of each copy, flagged (not blocked) for the administrator to fix
// before publishing: with the slots already in the target term, with the other copies, and within itself.
// copies: [{ slots }] (slots with course: { code } for the messages); termSlots: the target term's slots.
// Returns one list of messages per copy, in the same order.
export function findCopyConflicts(copies, termSlots) {
  return copies.map((copy, i) => {
    const others = [...termSlots, ...copies.filter((_, j) => j !== i).flatMap((c) => c.slots)];
    return [...findSlotClashes(copy.slots, others), ...findSlotClashes(copy.slots)].map(describeClash);
  });
}

// --- One course for several semesters at once (DMET 502: DMET semester 5 and CSEN semester 7) ---
// At GUC such a course is one timetable entry, but its groups are numbered per semester (5DMET1,
// 7MET2), so it is saved as one offering per semester ("part"), created together.

// "DMET semester 5", "CSEN + DMET semester 7"
export function describePart(eligibleGroups) {
  const majors = [...new Set(eligibleGroups.map((g) => g.major))];
  const semesters = [...new Set(eligibleGroups.map((g) => g.semester))];
  return `${majors.join(' + ')} semester ${semesters.join(', ')}`;
}

// Each part is one semester, and no two parts are for the same semester
// parts: [{ eligibleGroups }]. Returns a list of broken rules.
export function checkSemesterParts(parts) {
  const problems = [];
  if (parts.length < 2) problems.push('Give at least two semesters; a course for one semester is a normal offering');
  const seen = new Map(); // semester -> part number
  parts.forEach((part, i) => {
    const semesters = [...new Set(part.eligibleGroups.map((g) => g.semester))];
    if (semesters.length > 1) {
      problems.push(`Part ${i + 1} (${describePart(part.eligibleGroups)}) mixes semesters; each part is one semester`);
      return;
    }
    const [semester] = semesters;
    if (seen.has(semester)) {
      problems.push(`Parts ${seen.get(semester)} and ${i + 1} are both for semester ${semester}; put all its majors in one part`);
    } else {
      seen.set(semester, i + 1);
    }
  });
  return problems;
}

// Room or instructor clashes between the parts' slots (inside a part, checkNewOffering finds them)
// parts: [{ eligibleGroups, slots }]. Returns one message per clash.
export function findPartClashes(parts) {
  const problems = [];
  parts.forEach((part, i) => {
    for (const other of parts.slice(i + 1)) {
      for (const clash of findSlotClashes(part.slots, other.slots)) {
        problems.push(`${describePart(part.eligibleGroups)}: ${describeClash(clash)} (${describePart(other.eligibleGroups)})`);
      }
    }
  });
  return problems;
}

// --- A semester's groups, per major (req 22) ---
// Across a semester every core course of a major has the same lecture groups and tutorial groups
// (a tutorial group is the same students in every course). Each major has its own: CSEN 5 may have
// 2 lecture groups with 20 tutorial groups while DMET 5 has 1 with 2. In a course for both, DMET's
// lecture group attends one of CSEN's lectures (which one is free); tutorial groups are never shared.
// Electives and humanities are flexible: not every student takes them, so they may differ.

export const isFlexibleCourse = (course) => course?.courseType === 'elective' || course?.courseType === 'huma';

// The major a tutorial or lab section is for: its own, or the offering's only major
export function sectionMajor(slot, offeringMajors) {
  return slot.major || (offeringMajors.length === 1 ? offeringMajors[0] : null);
}

// One major's tutorial groups in an offering, grouped by the lecture they attend (the lecture numbers
// themselves don't matter, only which groups share one): [[1, 2, 3], [4, 5, 6]], ordered by first group
export function majorPartition(slots, major, offeringMajors) {
  const byLecture = new Map();
  for (const slot of slots) {
    if (slot.type === 'Lecture' || sectionMajor(slot, offeringMajors) !== major) continue;
    const lecture = Number(slot.lectureGroup) || 0;
    if (!byLecture.has(lecture)) byLecture.set(lecture, new Set());
    byLecture.get(lecture).add(Number(slot.groupNumber));
  }
  return [...byLecture.values()]
    .map((set) => [...set].sort((a, b) => a - b))
    .sort((a, b) => a[0] - b[0]);
}

// Req 25 (add a slot): a core course can't start a tutorial group or a lecture group its semester
// doesn't have: a new group goes into every core course of the semester at once (Offerings → Manage groups).
// Returns the message, or null when groupNumber is one the semester has.
//   kind: 'tutorial' (tutorials and labs) or 'lecture'; existing: the semester's numbers of that kind
//   "CHEM 102 is a core course, so a new tutorial group has to be added to every core course of CSEN
//    semester 1 at once. CSEN semester 1 has tutorial groups 1-4. To add group 5, go to Offerings → ..."
export function missingSemesterGroupMessage({ courseCode, major, semester, groupNumber, existing, kind = 'tutorial' }) {
  if (existing.includes(Number(groupNumber))) return null;
  const who = major ? `${major} semester ${semester}` : `semester ${semester}`;
  const plural = existing.length === 1 ? '' : 's';
  const has = existing.length ? `has ${kind} group${plural} ${formatGroups(existing)}` : `has no ${kind} groups yet`;
  const what = kind === 'lecture' ? `lecture group ${groupNumber}` : `group ${groupNumber}`;
  const how =
    kind === 'lecture'
      ? 'go to Offerings → Manage groups and choose "A new lecture group"'
      : 'go to Offerings → Manage groups';
  return (
    `${courseCode} is a core course, so a new ${kind} group has to be added to every core course of ${who} at once. ` +
    `${who.charAt(0).toUpperCase()}${who.slice(1)} ${has}. To add ${what}, ${how}.`
  );
}

// Req 26 (delete a slot): a core course can't lose a tutorial group on its own either; the same
// wording as missingSemesterGroupMessage, pointing to the same page.
//   "CHEM 102 is a core course, so a tutorial group has to be removed from every core course of
//    CSEN semester 1 at once. To remove group 5, go to Offerings → Manage groups → Remove a tutorial group."
export function removeSemesterGroupMessage({ courseCode, major, semester, groupNumber }) {
  const who = major ? `${major} semester ${semester}` : `semester ${semester}`;
  return (
    `${courseCode} is a core course, so a tutorial group has to be removed from every core course of ${who} at once. ` +
    `To remove group ${groupNumber}, go to Offerings → Manage groups → Remove a tutorial group.`
  );
}

// "2 lecture groups (groups 1-10 and 11-20)" / "1 lecture group (groups 1-2)" / "no tutorial groups"
export function partitionText(partition) {
  if (!partition.length) return 'no tutorial groups';
  const groups = partition.reduce((n, g) => n + g.length, 0);
  const parts = partition.map((g) => formatGroups(g));
  return `${partition.length} lecture group${partition.length === 1 ? '' : 's'} with ${groups} tutorial group${groups === 1 ? '' : 's'} (${
    parts.length === 1 ? `groups ${parts[0]}` : parts.map((p, i) => `lecture group ${i + 1}: groups ${p}`).join('; ')
  })`;
}

const samePartition = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// A new offering against the groups its majors already have this semester.
//   code: the new course's code; semester; mine: { [major]: partition } of the new offering;
//   references: { [major]: { code, partition } } (the first core course of that major with groups)
// Returns problems (errors for a core course; the service makes them warnings for a flexible one)
export function checkMajorGroups({ code, semester, mine, references }) {
  const problems = [];
  for (const [major, reference] of Object.entries(references)) {
    if (!reference) continue;
    const have = mine[major] ?? [];
    if (samePartition(have, reference.partition)) continue;
    const theirs = reference.partition.flat();
    const ours = have.flat();
    const missing = theirs.filter((n) => !ours.includes(n));
    const extra = ours.filter((n) => !theirs.includes(n));
    problems.push(
      `${code} must have the same groups for ${major} semester ${semester} as ${reference.code} (the first core course of ` +
        `${major} ${semester} this term): ${partitionText(reference.partition)}. ${code} has ${partitionText(have)}.` +
        `${missing.length ? ` Missing: ${formatGroups(missing)}.` : ''}${extra.length ? ` Not in ${major} ${semester}: ${formatGroups(extra)}.` : ''}` +
        `${!missing.length && !extra.length ? ' The groups are split between the lectures differently.' : ''}`
    );
  }
  return problems;
}
