// Rules: pure business functions with no database access (req 70: eligible courses, req 75: a course's slots)
// Same input always gives the same output. No await, no req/res.
// Only pure helpers are imported (time maths from core/utils).
import { timesOverlap } from '../../core/utils/time.js';

// Only the student's own Advisor or a Coordinator may plan the student's schedule (the same as
// opening the draft, req 62). advisorId may be populated ({ _id, ... }) or a bare id.
export function canPlanForStudent(viewer, student) {
  if (viewer.role === 'coordinator') return true;
  const advisorId = student.advisorId?._id ?? student.advisorId;
  return viewer.role === 'advisor' && advisorId != null && String(advisorId) === String(viewer.id);
}

// Only active advising students have an advising schedule
export const isPlannableStudent = (student) =>
  Boolean(student) && student.studentType === 'advising' && student.isActive !== false;

// Where a course sits in the student's semester progression. The list shows earlier and current
// semester courses first, then courses with no fixed semester (electives, languages), then future ones.
export const PROGRESSION_ORDER = { earlier: 0, current: 1, noFixedSemester: 2, future: 3 };
export function semesterProgression(recommendedSemester, currentSemester) {
  if (recommendedSemester == null) return 'noFixedSemester';
  if (recommendedSemester < currentSemester) return 'earlier';
  if (recommendedSemester === currentSemester) return 'current';
  return 'future';
}

// Terms have "Summer Round 1" and "Summer Round 2"; courses just say "Summer"
export const courseSeason = (termSeason) => (termSeason.startsWith('Summer') ? 'Summer' : termSeason);

// Completed courses: attempted, and the latest attempt is not a failure
export function completedCodes(attemptedCodes, failedAttempts) {
  const failed = new Set(failedAttempts.map((attempt) => attempt.courseCode));
  return attemptedCodes.filter((code) => !failed.has(code));
}

// Req 70: the catalogue courses of the student's major that are
//   - not completed, not a mandatory candidate (req 61's list) and not already registered,
//   - with every prerequisite completed (or none),
//   - offered in the term's season, and with a published offering in the term.
// There is no semester limit: future-semester courses are allowed, but listed after the earlier
// and current ones.
// curriculum: the major's catalogue courses ({ code, name, creditHours, courseType,
//   recommendedSemester, offeringSeasons, prerequisites: [{ code }] });
// passedCodes / mandatoryCodes / currentCodes: course codes; termSeason: the term's season;
// offeringsByCode: { 'CSEN 401': [{ offeringId, eligibleGroups }] }; currentSemester: the student's.
// Returns { courses, excluded }: excluded lists every other course with why it is left out.
export function listEligibleCourses({
  curriculum,
  passedCodes,
  mandatoryCodes,
  currentCodes,
  termSeason,
  offeringsByCode,
  currentSemester,
}) {
  const passed = new Set(passedCodes);
  const mandatory = new Set(mandatoryCodes);
  const current = new Set(currentCodes);
  const season = courseSeason(termSeason);

  const courses = [];
  const excluded = [];
  for (const course of curriculum) {
    const reasons = [];
    if (passed.has(course.code)) {
      reasons.push('Already completed');
    } else if (mandatory.has(course.code)) {
      reasons.push('Mandatory candidate (failed or unattended): chosen from the mandatory list');
    } else if (current.has(course.code)) {
      // currentCodes are the courses of the student's processed schedule in the term running today
      reasons.push('Already registered in the current term');
    } else {
      const missing = course.prerequisites.filter((p) => !passed.has(p.code)).map((p) => p.code);
      if (missing.length) reasons.push(`Prerequisite(s) not completed: ${missing.join(', ')}`);
      if (!course.offeringSeasons.includes(season)) {
        reasons.push(`Not offered in ${season} (offered in ${course.offeringSeasons.join(', ')})`);
      }
      if (!offeringsByCode[course.code]?.length) reasons.push('No published offering in this term');
    }

    if (reasons.length) {
      excluded.push({ courseCode: course.code, courseName: course.name, reasons });
      continue;
    }
    courses.push({
      courseCode: course.code,
      courseName: course.name,
      creditHours: course.creditHours,
      courseType: course.courseType,
      recommendedSemester: course.recommendedSemester,
      progression: semesterProgression(course.recommendedSemester, currentSemester),
      offerings: offeringsByCode[course.code],
    });
  }

  // Earlier and current semesters first, then no fixed semester, then future; then by semester and code
  courses.sort(
    (a, b) =>
      PROGRESSION_ORDER[a.progression] - PROGRESSION_ORDER[b.progression] ||
      (a.recommendedSemester ?? 0) - (b.recommendedSemester ?? 0) ||
      a.courseCode.localeCompare(b.courseCode)
  );
  excluded.sort((a, b) => a.courseCode.localeCompare(b.courseCode));
  return { courses, excluded };
}

// --- Req 75: a chosen course's lecture, tutorial and lab slots with their remaining capacity ---

// A lecture is shared by every major of the offering; a tutorial or lab section is for one major.
// Sections saved without a major are open to any of the offering's majors.
export function isSectionForMajor(slot, major) {
  return slot.type === 'Lecture' || !slot.major || slot.major === major;
}

// "CSEN 401 Lecture 1 (Sat 08:15-09:45)"
const meetingLabel = (s) => `${s.courseCode ? `${s.courseCode} ` : ''}${s.type} ${s.groupNumber} (${s.day} ${s.startTime}-${s.endTime})`;

// One weekly meeting as the advisor sees it: remaining capacity (computed, never stored), whether it
// is full, whether the student already has it, and what it overlaps in the student's schedule.
// scheduleSlots: the slots already in the student's schedule for the term ({ slotId, courseCode, type,
// groupNumber, day, startTime, endTime }).
function toMeeting(slot, scheduleSlots) {
  const remainingCapacity = slot.remainingCapacity ?? slot.maxCapacity - (slot.assignedCount ?? 0);
  return {
    slotId: slot._id,
    day: slot.day,
    startTime: slot.startTime,
    endTime: slot.endTime,
    room: slot.room,
    instructor: slot.instructor?.name ?? null,
    maxCapacity: slot.maxCapacity,
    remainingCapacity,
    full: remainingCapacity <= 0,
    inSchedule: scheduleSlots.some((s) => String(s.slotId) === String(slot._id)),
    clashes: scheduleSlots
      .filter((s) => String(s.slotId) !== String(slot._id) && timesOverlap(s, slot))
      .map((s) => `Overlaps ${meetingLabel(s)}`),
  };
}

// The weekly meetings of each group number of one type, e.g. Tutorial 3 meeting Sun and Tue
function groupsOfType(slots, type, scheduleSlots) {
  const byNumber = new Map();
  for (const slot of slots.filter((s) => s.type === type)) {
    if (!byNumber.has(slot.groupNumber)) {
      byNumber.set(slot.groupNumber, {
        type,
        groupNumber: slot.groupNumber,
        ...(type === 'Lecture' ? {} : { lectureGroup: slot.lectureGroup ?? null, major: slot.major ?? null }),
        meetings: [],
      });
    }
    byNumber.get(slot.groupNumber).meetings.push(toMeeting(slot, scheduleSlots));
  }
  const DAY_ORDER = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'];
  const groups = [...byNumber.values()].sort((a, b) => a.groupNumber - b.groupNumber);
  for (const group of groups) {
    group.meetings.sort((a, b) => DAY_ORDER.indexOf(a.day) - DAY_ORDER.indexOf(b.day) || a.startTime.localeCompare(b.startTime));
  }
  return groups;
}

// Req 75: a course's slots in a term, the way GUC students read them: for each published offering,
// each lecture group with the tutorials and labs that belong to it (their lectureGroup). Tutorials and
// labs whose lecture group has no lecture (e.g. a lab-only course) are listed under `sections`.
// slots: findSlots' populated slots (with remainingCapacity and offering: { _id, eligibleGroups });
// major: the student's (other majors' tutorial/lab sections are left out); scheduleSlots: see toMeeting.
export function buildCourseSlots({ slots, major, scheduleSlots = [] }) {
  const mine = slots.filter((slot) => isSectionForMajor(slot, major));
  const byOffering = new Map();
  for (const slot of mine) {
    const id = String(slot.offering?._id ?? slot.offering);
    if (!byOffering.has(id)) byOffering.set(id, { offering: slot.offering, slots: [] });
    byOffering.get(id).slots.push(slot);
  }

  return [...byOffering.values()].map(({ offering, slots: offeringSlots }) => {
    const lectures = groupsOfType(offeringSlots, 'Lecture', scheduleSlots);
    const sections = ['Tutorial', 'Lab'].flatMap((type) => groupsOfType(offeringSlots, type, scheduleSlots));
    const lectureNumbers = new Set(lectures.map((l) => l.groupNumber));
    return {
      offeringId: offering?._id ?? offering,
      eligibleGroups: (offering?.eligibleGroups ?? []).map(({ major: m, semester }) => ({ major: m, semester })),
      lectureGroups: lectures.map((lecture) => ({
        ...lecture,
        sections: sections.filter((s) => s.lectureGroup === lecture.groupNumber),
      })),
      // tutorials and labs not under one of this offering's lectures
      sections: sections.filter((s) => !lectureNumbers.has(s.lectureGroup)),
    };
  });
}

// --- Req 76: assign a student's lecture, tutorial and lab slots for a selected course ---

// Schedules the advisor may still change: an open draft, or a processed one that was reopened
export const ASSIGNABLE_SCHEDULE_STATUSES = ['Draft', 'Reopened'];

// "CSEN 501 Lab 1 (Wed 13:45-15:15)"
const slotLabel = (slot) =>
  `${slot.course?.code ?? slot.courseCode ?? ''} ${slot.type} ${slot.groupNumber} (${slot.day} ${slot.startTime}-${slot.endTime})`.trim();

// Req 76: may these slots be assigned to the student for this course? Pure: everything it needs is passed in.
//   course: { _id, code }; termId; major: the student's;
//   requestedIds: the slot ids asked for; slots: the ones found (populated: course, offering { status });
//   scheduleSlots: what the student's schedule already has ({ slotId, courseCode, type, groupNumber, day, startTime, endTime }).
//   offeringId (optional): the offering the draft's course list gives for this course (Team 4's req 71);
//     slots of any other offering are refused.
// Returns { problems, alreadyAssigned, clashes, warnings }:
//   problems (400): unknown slots, another course, offering or term, unpublished, another major's section,
//     a slot already in the schedule, two groups of one type;
//   alreadyAssigned (409): messages for each type where the student already has ANOTHER group of this
//     course (change or remove it instead). Missing types, or missing meetings of a group the student
//     already has, can be added: a partly assigned course is completed here.
//   clashes (409): overlaps with the schedule or between the chosen slots;
//   warnings: allowed but worth knowing (a tutorial or lab under another lecture group than the student's lecture).
// Partial assignments are allowed (e.g. only the lecture now): missing parts are reported by req 79.
export function checkAssignment({ course, termId, major, requestedIds, slots, scheduleSlots = [], offeringId }) {
  const problems = [];
  const warnings = [];

  // 1. Every slot exists and is a usable slot of this course (and of the draft's offering) for this student
  const found = new Set(slots.map((slot) => String(slot._id)));
  const unknown = requestedIds.filter((id) => !found.has(String(id)));
  if (unknown.length) problems.push(`Unknown slot(s): ${unknown.join(', ')}`);
  for (const slot of slots) {
    const label = slotLabel(slot);
    if (String(slot.course?._id ?? slot.course) !== String(course._id)) problems.push(`${label} is not a slot of ${course.code}`);
    else if (offeringId && String(slot.offering?._id ?? slot.offering) !== String(offeringId)) {
      problems.push(`${label} is not from the ${course.code} offering in the draft's course list`);
    }
    else if (String(slot.term) !== String(termId)) problems.push(`${label} is in another term`);
    else if (slot.offering?.status !== 'published') problems.push(`${label} belongs to an offering that is not published`);
    else if (!isSectionForMajor(slot, major)) problems.push(`${label} is a ${slot.major} section, not for ${major} students`);
    else if (scheduleSlots.some((s) => String(s.slotId) === String(slot._id))) problems.push(`${label} is already in the student's schedule`);
  }

  // 2. One group per type (e.g. Tutorial 5 and Lab 6 are fine; Tutorial 5 and Tutorial 6 are not)
  const groupsByType = {};
  for (const slot of slots) (groupsByType[slot.type] ??= new Set()).add(slot.groupNumber);
  for (const [type, numbers] of Object.entries(groupsByType)) {
    if (numbers.size > 1) problems.push(`Choose one ${type} group, not ${[...numbers].sort((a, b) => a - b).map((n) => `${type} ${n}`).join(' and ')}`);
  }

  // 3. A tutorial or lab under another lecture group than the student's lecture (the chosen one, or the
  //    one already in the schedule): allowed, but said
  const mine = scheduleSlots.filter((s) => s.courseCode === course.code);
  const lecture = slots.find((slot) => slot.type === 'Lecture') ?? mine.find((s) => s.type === 'Lecture');
  if (lecture) {
    const reported = new Set();
    for (const slot of slots.filter((s) => s.type !== 'Lecture' && s.lectureGroup != null)) {
      const key = `${slot.type} ${slot.groupNumber}`;
      if (slot.lectureGroup !== lecture.groupNumber && !reported.has(key)) {
        warnings.push(`${key} belongs to Lecture ${slot.lectureGroup}, not the student's Lecture ${lecture.groupNumber}`);
        reported.add(key);
      }
    }
  }

  // 4. A second group of a type the student already has (reassigning is a change or a removal, not a
  //    new assignment). The same group's missing meetings and the course's missing types are fine.
  const alreadyAssigned = [];
  for (const type of Object.keys(groupsByType)) {
    const chosen = [...groupsByType[type]];
    const existing = [...new Set(mine.filter((s) => s.type === type).map((s) => s.groupNumber))];
    const other = existing.filter((n) => !chosen.includes(n));
    if (other.length) {
      alreadyAssigned.push(
        `${course.code} already has ${other.map((n) => `${type} ${n}`).join(' and ')}: change it (req 77) or remove it (req 78) first`
      );
    }
  }

  // 5. No overlap with the rest of the schedule, or between the chosen slots
  const clashes = [];
  for (const slot of slots) {
    for (const other of scheduleSlots) {
      if (String(other.slotId) !== String(slot._id) && timesOverlap(slot, other)) {
        clashes.push(`${slotLabel(slot)} overlaps ${slotLabel(other)}`);
      }
    }
  }
  slots.forEach((slot, i) => {
    for (const other of slots.slice(i + 1)) {
      if (timesOverlap(slot, other)) clashes.push(`${slotLabel(slot)} overlaps ${slotLabel(other)}`);
    }
  });

  return { problems, alreadyAssigned, clashes, warnings };
}

// --- Req 77: change a student's assigned lecture, tutorial or lab slot ---

// Why a slot cannot be added for this course; null when it can (course, the draft's offering when
// given, term, published, major)
function newSlotProblem(slot, { course, termId, major, offeringId }) {
  const label = slotLabel(slot);
  if (String(slot.course?._id ?? slot.course) !== String(course._id)) return `${label} is not a slot of ${course.code}`;
  if (offeringId && String(slot.offering?._id ?? slot.offering) !== String(offeringId)) {
    return `${label} is not from the ${course.code} offering in the draft's course list`;
  }
  if (String(slot.term) !== String(termId)) return `${label} is in another term`;
  if (slot.offering?.status !== 'published') return `${label} belongs to an offering that is not published`;
  if (!isSectionForMajor(slot, major)) return `${label} is a ${slot.major} section, not for ${major} students`;
  return null;
}

// Req 77: may the student's slots fromIds of this course be replaced by toIds? Pure.
//   course: { _id, code }; termId; major: the student's;
//   fromIds / toIds: the slot ids to give up / to take;
//   courseSlots: the slots of this course the schedule has now (populated: type, groupNumber, lectureGroup, ...);
//   toSlots: the slots found for toIds (populated: course, offering { status }, term, ...);
//   scheduleSlots: every slot in the schedule ({ slotId, courseCode, type, groupNumber, day, startTime, endTime }).
// The new slots may be of any type of the same course, but afterwards the course must still have at
// most one group per type. offeringId (optional): the draft's offering for the course; the new slots
// must come from it. Returns { problems (400), clashes (409), warnings }.
export function checkChange({ course, termId, major, fromIds, toIds, courseSlots, toSlots, scheduleSlots = [], offeringId }) {
  const problems = [];
  const has = (list, id) => list.some((x) => String(x) === String(id));

  // 1. What is given up: slots of this course the student has now
  for (const id of fromIds) {
    if (!courseSlots.some((s) => String(s._id) === String(id))) problems.push(`Slot ${id} is not a ${course.code} slot in the student's schedule`);
  }
  // 2. What is taken: real, usable slots of this course, not in the schedule already
  const found = new Set(toSlots.map((s) => String(s._id)));
  const unknown = toIds.filter((id) => !found.has(String(id)));
  if (unknown.length) problems.push(`Unknown slot(s): ${unknown.join(', ')}`);
  for (const slot of toSlots) {
    const problem = newSlotProblem(slot, { course, termId, major, offeringId });
    if (problem) problems.push(problem);
    else if (has(fromIds, slot._id)) problems.push(`${slotLabel(slot)} is both given up and taken`);
    else if (scheduleSlots.some((s) => String(s.slotId) === String(slot._id))) problems.push(`${slotLabel(slot)} is already in the student's schedule`);
  }

  // 3. The course after the change: still one group per type (the type may change, so the result is checked)
  const result = [...courseSlots.filter((s) => !has(fromIds, s._id)), ...toSlots];
  const groupsByType = {};
  for (const slot of result) (groupsByType[slot.type] ??= new Set()).add(slot.groupNumber);
  for (const [type, numbers] of Object.entries(groupsByType)) {
    if (numbers.size > 1) {
      problems.push(`After the change ${course.code} would have ${[...numbers].sort((a, b) => a - b).map((n) => `${type} ${n}`).join(' and ')}: choose one ${type} group`);
    }
  }

  // 4. Warning only: a tutorial or lab under another lecture group than the student's lecture
  const warnings = [];
  const lecture = result.find((s) => s.type === 'Lecture');
  if (lecture) {
    const reported = new Set();
    for (const slot of result.filter((s) => s.type !== 'Lecture' && s.lectureGroup != null)) {
      const key = `${slot.type} ${slot.groupNumber}`;
      if (slot.lectureGroup !== lecture.groupNumber && !reported.has(key)) {
        warnings.push(`${key} belongs to Lecture ${slot.lectureGroup}, not the student's Lecture ${lecture.groupNumber}`);
        reported.add(key);
      }
    }
  }

  // 5. No overlap with what stays in the schedule (the slots given up don't count), or between the new slots
  const staying = scheduleSlots.filter((s) => !has(fromIds, s.slotId));
  const clashes = [];
  for (const slot of toSlots) {
    for (const other of staying) {
      if (String(other.slotId) !== String(slot._id) && timesOverlap(slot, other)) clashes.push(`${slotLabel(slot)} overlaps ${slotLabel(other)}`);
    }
  }
  toSlots.forEach((slot, i) => {
    for (const other of toSlots.slice(i + 1)) if (timesOverlap(slot, other)) clashes.push(`${slotLabel(slot)} overlaps ${slotLabel(other)}`);
  });

  return { problems, clashes, warnings };
}

// --- Req 78: remove a student's assigned lecture, tutorial or lab slots ---

// Req 78: which of the student's slots of this course are removed, and is it allowed? Pure.
//   course: { code, lectureHours, tutorialHours, labHours };
//   slotIds: the slots to remove, or undefined/empty for the whole course (Team 4's req 72);
//   courseSlots: this course's slots in the schedule now ({ _id, type, groupNumber, ... }).
// Removing can't create an overlap, so only what is removed is checked.
// Returns { problems (400), removeIds, warnings } — warnings say when part of the course is left
// behind (e.g. a tutorial without its lecture); req 79 reports that too.
export function checkRemoval({ course, slotIds, courseSlots }) {
  const problems = [];
  if (!courseSlots.length) {
    return { problems: [`${course.code} is not in the student's schedule`], removeIds: [], warnings: [] };
  }
  const wholeCourse = !slotIds?.length;
  const removeIds = wholeCourse ? courseSlots.map((s) => s._id) : slotIds;
  for (const id of removeIds) {
    if (!courseSlots.some((s) => String(s._id) === String(id))) {
      problems.push(`Slot ${id} is not a ${course.code} slot in the student's schedule`);
    }
  }

  const warnings = [];
  const left = courseSlots.filter((s) => !removeIds.some((id) => String(id) === String(s._id)));
  if (left.length) {
    const has = (type) => left.some((s) => s.type === type);
    const kept = [...new Set(left.map((s) => `${s.type} ${s.groupNumber}`))].join(', ');
    const HOURS = { Lecture: 'lectureHours', Tutorial: 'tutorialHours', Lab: 'labHours' };
    const missing = Object.keys(HOURS).filter((type) => course[HOURS[type]] > 0 && !has(type));
    if (missing.length) warnings.push(`${course.code} now has ${kept} but no ${missing.join(' or ')}`);
  }
  return { problems, removeIds, warnings };
}

// --- Req 79: every validation issue in an advising student's draft schedule ---

// The mandatory courses a term's schedule must hold: only those given in that term (a published
// offering). A failed Winter-only course can't be in a Spring schedule, so it isn't missing there;
// the same rule Team 5's mandatory selection (req 63) uses to offer them.
//   mandatoryCandidates: [{ courseCode, ... }]; offeredCodes: the codes with a published offering in the term
export function mandatoryDueInTerm(mandatoryCandidates, offeredCodes) {
  const offered = new Set([...offeredCodes].map(codeKey));
  return mandatoryCandidates.filter((candidate) => offered.has(codeKey(candidate.courseCode)));
}

// Blocking issues stop the schedule from being marked Ready for Student Review (Team 4's req 80);
// warnings are shown but allowed
export const ISSUE_SEVERITIES = { BLOCKING: 'blocking', WARNING: 'warning' };

// The kinds of issue, in the order they are listed
export const ISSUE_TYPES = [
  'emptySchedule',
  'notInCourseList',
  'missingMandatory',
  'missingSlot',
  'duplicateGroup',
  'prerequisite',
  'unpublishedOffering',
  'clash',
  'overCapacity',
  'creditHours',
  'lectureGroupMismatch',
];

// Course codes compared ignoring case and spaces ("CSEN401" = "csen 401")
const codeKey = (code) => String(code ?? '').replace(/\s+/g, '').toUpperCase();

// 2 hours = 1 weekly meeting, odd hours rounded up (the same as the offerings module)
const HOURS_OF_TYPE = { Lecture: 'lectureHours', Tutorial: 'tutorialHours', Lab: 'labHours' };
const meetingsNeeded = (course, type) => Math.ceil((course?.[HOURS_OF_TYPE[type]] ?? 0) / 2);

// Req 79: every issue in a schedule, blocking first. Pure: everything it needs is passed in.
//   slots: the schedule's slots, populated (course { code, name, creditHours, lectureHours,
//     tutorialHours, labHours }, offering { status }, type, groupNumber, lectureGroup, day, startTime,
//     endTime, maxCapacity, assignedCount);
//   mandatoryCandidates: req 61's list without approved removals ([{ courseCode, courseName, reason }]);
//   prerequisitesByCode: { 'CSEN 401': ['CSEN 301'] } for the courses in the schedule;
//   passedCodes: the courses the student has completed;
//   allowance: calcAllowance's credit hours (null when the semester has none: not checked);
//   activeExtraHours: the extra hours the student can use this term: approved AND paid or deferred
//     (Team 2's getActiveExtraHours; approved but unpaid hours don't count yet, reqs 87, 91, 92);
//   draftCourses (optional): the courses in the draft's course list (Team 4's req 71 and Team 5's
//     req 63), as catalogue courses ({ code, name, creditHours, lectureHours, tutorialHours, labHours }).
//     When given, every listed course is checked, also one with no slots yet, and slots of a course
//     that is not in the list are reported.
// Returns { creditHours, issues: [{ type, severity, courseCode, message }], summary: { blocking, warnings, valid } }.
export function validateSchedule({
  slots,
  mandatoryCandidates = [],
  prerequisitesByCode = {},
  passedCodes = [],
  allowance,
  activeExtraHours = 0,
  draftCourses,
}) {
  const issues = [];
  const add = (type, severity, courseCode, message) => issues.push({ type, severity, courseCode, message });
  const { BLOCKING, WARNING } = ISSUE_SEVERITIES;

  // The schedule's courses, each with its slots
  const courses = new Map();
  for (const slot of slots) {
    const key = codeKey(slot.course?.code);
    if (!courses.has(key)) courses.set(key, { course: slot.course, slots: [] });
    courses.get(key).slots.push(slot);
  }

  // The draft's course list: slots of a course that isn't listed are an issue, and a listed course
  // with no slots yet is still checked below (so its missing lecture, tutorial and lab are reported)
  if (draftCourses) {
    const listed = new Set(draftCourses.map((c) => codeKey(c.code)));
    for (const { course } of courses.values()) {
      if (!listed.has(codeKey(course?.code))) {
        add('notInCourseList', BLOCKING, course?.code,
          `${course?.code} has slots in the schedule but is not in the draft's course list: add the course or remove its slots`);
      }
    }
    for (const course of draftCourses) {
      if (!courses.has(codeKey(course.code))) courses.set(codeKey(course.code), { course, slots: [] });
    }
  }

  // 1. Nothing in the schedule yet (no slots, and no listed course either)
  if (!slots.length && !draftCourses?.length) add('emptySchedule', BLOCKING, null, 'The schedule has no courses yet');

  // 2. Mandatory courses (failed or unattended) that are not in the schedule
  for (const candidate of mandatoryCandidates) {
    if (courses.has(codeKey(candidate.courseCode))) continue;
    add('missingMandatory', BLOCKING, candidate.courseCode,
      `${candidate.courseCode} ${candidate.courseName ?? ''} is mandatory (${candidate.reason}) but is not in the schedule`.replace(/\s+/g, ' '));
  }

  for (const { course, slots: courseSlots } of courses.values()) {
    const code = course?.code;

    // 3. Required lecture, tutorial and lab slots: one group of each type with hours, with all its meetings
    for (const type of Object.keys(HOURS_OF_TYPE)) {
      const needed = meetingsNeeded(course, type);
      const ofType = courseSlots.filter((s) => s.type === type);
      const groups = [...new Set(ofType.map((s) => s.groupNumber))].sort((a, b) => a - b);
      if (groups.length > 1) {
        add('duplicateGroup', BLOCKING, code, `${code} has ${groups.map((n) => `${type} ${n}`).join(' and ')}: keep one ${type} group`);
      } else if (needed > 0 && !ofType.length) {
        add('missingSlot', BLOCKING, code, `${code} has no ${type} assigned`);
      } else if (needed > 0 && ofType.length < needed) {
        add('missingSlot', BLOCKING, code, `${code} ${type} ${groups[0]} has ${ofType.length} of its ${needed} weekly meetings assigned`);
      }
    }

    // 4. Prerequisites not completed
    const passed = new Set(passedCodes.map(codeKey));
    const missing = (prerequisitesByCode[code] ?? []).filter((p) => !passed.has(codeKey(p)));
    if (missing.length) {
      add('prerequisite', BLOCKING, code, `${code} needs ${missing.join(', ')} completed first`);
    }

    // 5. Slots of an offering that is no longer published
    if (courseSlots.some((s) => s.offering?.status !== 'published')) {
      add('unpublishedOffering', BLOCKING, code, `${code}'s offering is not published`);
    }

    // 6. Warning: a tutorial or lab under another lecture group than the student's lecture
    const lecture = courseSlots.find((s) => s.type === 'Lecture');
    if (lecture) {
      const reported = new Set();
      for (const s of courseSlots.filter((x) => x.type !== 'Lecture' && x.lectureGroup != null)) {
        const key = `${s.type} ${s.groupNumber}`;
        if (s.lectureGroup !== lecture.groupNumber && !reported.has(key)) {
          add('lectureGroupMismatch', WARNING, code, `${code} ${key} belongs to Lecture ${s.lectureGroup}, not the student's Lecture ${lecture.groupNumber}`);
          reported.add(key);
        }
      }
    }
  }

  // 7. Timetable clashes between any two slots
  slots.forEach((slot, i) => {
    for (const other of slots.slice(i + 1)) {
      if (timesOverlap(slot, other)) {
        add('clash', BLOCKING, slot.course?.code, `${slotLabel(slot)} overlaps ${slotLabel(other)}`);
      }
    }
  });

  // 8. Slots holding more students than their capacity (e.g. the capacity was lowered afterwards)
  for (const slot of slots) {
    if ((slot.assignedCount ?? 0) > slot.maxCapacity) {
      add('overCapacity', BLOCKING, slot.course?.code,
        `${slotLabel(slot)} has ${slot.assignedCount} students for ${slot.maxCapacity} seats`);
    }
  }

  // 9. Credit hours over the allowance plus approved extra hours (not checked when the student's
  //    semester has no allowance, e.g. semesters 1-2: said as a warning)
  const selected = [...courses.values()].reduce((sum, { course }) => sum + (course?.creditHours ?? 0), 0);
  const allowed = allowance == null ? null : allowance + activeExtraHours;
  if (allowed == null) {
    add('creditHours', WARNING, null, `No credit-hour allowance for the student's semester, so the ${selected} selected credit hours were not checked`);
  } else if (selected > allowed) {
    add('creditHours', BLOCKING, null,
      `${selected} credit hours selected, but only ${allowed} are allowed (${allowance} allowance + ${activeExtraHours} paid or deferred extra): ${selected - allowed} over`);
  }

  // Blocking first, then by kind of issue, then by course
  const rank = (issue) => (issue.severity === BLOCKING ? 0 : 1);
  issues.sort((a, b) =>
    rank(a) - rank(b) ||
    ISSUE_TYPES.indexOf(a.type) - ISSUE_TYPES.indexOf(b.type) ||
    String(a.courseCode ?? '').localeCompare(String(b.courseCode ?? '')));

  const blocking = issues.filter((issue) => issue.severity === BLOCKING).length;
  return {
    creditHours: {
      selected,
      allowance,
      activeExtra: activeExtraHours,
      allowed,
      remaining: allowed == null ? null : Math.max(0, allowed - selected),
    },
    issues,
    summary: { blocking, warnings: issues.length - blocking, valid: blocking === 0 },
  };
}
