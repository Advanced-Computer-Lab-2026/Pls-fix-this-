// Rules: pure business functions with no database access


const STAFF_ROLES = ['administrator', 'advisor', 'coordinator'];

// Slot.type values (Team 3's Slot model) — change here if they spell them differently
export const SLOT_TYPES = { LECTURE: 'Lecture', TUTORIAL: 'Tutorial', LAB: 'Lab' };
export const LECTURE_GROUP_TYPES = [SLOT_TYPES.LECTURE];                  // req 28
export const TUTORIAL_GROUP_TYPES = [SLOT_TYPES.TUTORIAL, SLOT_TYPES.LAB]; // req 28

// req 28
export const slotsClash = (a, b) =>
  a.day === b.day &&
  toMinutes(a.startTime) < toMinutes(b.endTime) &&
  toMinutes(b.startTime) < toMinutes(a.endTime);


export const findClashes = (slots) => {
  const clashes = [];
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      if (slotsClash(slots[i], slots[j])) clashes.push([slots[i], slots[j]]);
    }
  }
  return clashes;
};

export const allOfType = (slots, types) => slots.every((slot) => types.includes(slot.type));

// The teaching periods of a GUC day. Free time is reported in these periods.
export const PERIODS = [
  { startTime: '08:15', endTime: '09:45' },
  { startTime: '10:00', endTime: '11:30' },
  { startTime: '11:45', endTime: '13:15' },
  { startTime: '13:45', endTime: '15:15' },
  { startTime: '15:45', endTime: '17:15' },
];

// The slots that overlap a time ({ day, startTime, endTime }); [] when the time is free
export const clashesWith = (time, slots) => slots.filter((slot) => slotsClash(time, slot));

// Every period of the week in which a timetable (a list of slots) has nothing
export const freePeriods = (slots) =>
  DAYS.flatMap((day) => PERIODS.map((period) => ({ day, ...period })))
    .filter((period) => clashesWith(period, slots).length === 0);

// The periods that appear in every list (free for all the timetables at once)
export const commonPeriods = (lists) => {
  if (lists.length === 0) return [];
  const key = (period) => `${period.day} ${period.startTime}`;
  const rest = lists.slice(1).map((list) => new Set(list.map(key)));
  return lists[0].filter((period) => rest.every((set) => set.has(key(period))));
};


// req 31 — viewer = { id, role, studentType } (studentType: 'normal' | 'advising', students only)
export const canViewSchedule = (viewer, schedule) => {
  if (STAFF_ROLES.includes(viewer.role)) return true;
  if (viewer.role !== 'student') return false;

  const isOwn = String(schedule.student) === String(viewer.id);
  if (!isOwn) return false;

  if (viewer.studentType === 'normal') {
    return schedule.status === 'Processed';
  }
  if (viewer.studentType === 'advising') {
    return schedule.status === 'Processed' || schedule.status === 'Ready for Student Review';
  }
  return false;
};

// GUC teaching week (Friday is always off); same spelling as Team 3's Slot.day
const DAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'];

// '08:30' → 510 minutes (also used by slotsClash — keep only one copy)
const toMinutes = (time) => {
  const [hours, minutes] = time.split(':');
  return Number(hours) * 60 + Number(minutes);
};

// req 31 — group slots by day, each day sorted by start time
export const buildWeek = (slots) => {
  const week = {};
  for (const day of DAYS) {
    week[day] = [];
  }
  for (const slot of slots) {
    if (week[slot.day]) {
      week[slot.day].push(slot);
    }
  }
  for (const day of DAYS) {
    week[day].sort((a, b) => toMinutes(a.startTime) - toMinutes(b.startTime));
  }
  return week;
};

// req 31 — days with no classes
export const daysOff = (slots) =>
  DAYS.filter((day) => !slots.some((slot) => slot.day === day));

// req 32 — total credit hours of a list of courses
export const totalCreditHours = (courses) => {
  return courses.reduce((sum, course) => sum + (course.creditHours || 0), 0);
};

// A slot's course id, whether slot.course is an id or a populated course
const courseKey = (slot) => String(slot.course?._id ?? slot.course);

// req 28 — courses in the tutorial group whose lecture is missing from the parent lecture group.
// coursesWithLectures: ids of courses that have lecture slots at all this term, so lab-only
// courses (e.g. CSEN 704, CHEMp 102) are not reported. Returns [] when everything is covered.
export const missingLectures = (tutorialSlots, lectureSlots, coursesWithLectures) => {
  const covered = new Set(lectureSlots.map(courseKey));
  const needLecture = new Set([...coursesWithLectures].map(String));
  const missing = new Set();
  for (const slot of tutorialSlots) {
    const course = courseKey(slot);
    if (needLecture.has(course) && !covered.has(course)) missing.add(course);
  }
  return [...missing];
};

// req 28 — "CSEN 102 Lecture 1 (Sat 08:30-10:00)", for error messages
export const slotLabel = (slot) => {
  const code = slot.course?.code ? `${slot.course.code} ` : '';
  return `${code}${slot.type} ${slot.groupNumber} (${slot.day} ${slot.startTime}-${slot.endTime})`;
};

// req 28 — why a slot cannot go into a template for this term, major and semester, or null if it can.
// slot.offering is Team 3's populated offering: { status, term, eligibleGroups }
export const templateBlocker = (slot, { termId, major, semester }) => {
  const offering = slot.offering;
  if (!offering || offering.status !== 'published') return 'its offering is not published';
  if (String(offering.term) !== String(termId)) return 'it belongs to another term';
  const eligible = (offering.eligibleGroups ?? [])
    .some((group) => group.major === major && group.semester === semester);
  if (!eligible) return `its offering is not open to ${major} semester ${semester}`;
  // A tutorial or lab section the administrator set aside for another major (lectures are shared)
  if (slot.type !== 'Lecture' && slot.major && slot.major !== major) return `it is a ${slot.major} section`;
  return null;
};

// One group = every weekly meeting that shares an offering, type and group number
const groupKey = (slot) => `${String(slot.offering?._id ?? slot.offering)}|${slot.type}|${slot.groupNumber}`;

// req 28 — meetings of the chosen groups that were left out. A group can meet several times a
// week (MATH 103 Lecture 1: Sat and Mon), and a template must contain all of its meetings.
// candidates: every slot of the offerings involved. Returns [] when nothing is missing.
export const missingMeetings = (chosen, candidates) => {
  const chosenIds = new Set(chosen.map((slot) => String(slot._id)));
  const groups = new Set(chosen.map(groupKey));
  return candidates.filter((slot) => groups.has(groupKey(slot)) && !chosenIds.has(String(slot._id)));
};

// req 28 — courses given more than one group of the same type (e.g. CSEN 102 Lecture 1 and Lecture 2):
// a student attends one lecture, one tutorial and one lab group per course.
// Returns [{ courseCode, type, groupNumbers }], or [] when every course has one group per type.
export const duplicateGroups = (slots) => {
  const byCourseType = new Map();
  for (const slot of slots) {
    const key = `${courseKey(slot)}|${slot.type}`;
    const entry = byCourseType.get(key) ?? { courseCode: slot.course?.code, type: slot.type, groupNumbers: new Set() };
    entry.groupNumbers.add(slot.groupNumber);
    byCourseType.set(key, entry);
  }
  return [...byCourseType.values()]
    .filter((entry) => entry.groupNumbers.size > 1)
    .map((entry) => ({ ...entry, groupNumbers: [...entry.groupNumbers].sort((a, b) => a - b) }));
};

// req 28 — tutorial and lab slots that belong to a different lecture group than the one in the
// parent template. Team 3 stores on each tutorial/lab the group number of its lecture (lectureGroup).
export const wrongLectureGroup = (tutorialSlots, lectureSlots) => {
  const lectureOf = new Map(lectureSlots.map((slot) => [courseKey(slot), slot.groupNumber]));
  return tutorialSlots.filter((slot) =>
    slot.lectureGroup != null &&
    lectureOf.has(courseKey(slot)) &&
    lectureOf.get(courseKey(slot)) !== slot.lectureGroup);
};

// req 29 — the parts of its courses a template is missing: a course with tutorial or lab hours
// needs a tutorial or lab slot, and so on. slots: the lecture group's slots + the tutorial group's.
// Returns [{ courseCode, type }], or [] when the template is complete and can be published.
const HOURS_FIELD = { Lecture: 'lectureHours', Tutorial: 'tutorialHours', Lab: 'labHours' };
export const missingComponents = (slots) => {
  const byCourse = new Map();
  for (const slot of slots) {
    const entry = byCourse.get(courseKey(slot)) ?? { course: slot.course, types: new Set() };
    entry.types.add(slot.type);
    byCourse.set(courseKey(slot), entry);
  }
  const missing = [];
  for (const { course, types } of byCourse.values()) {
    for (const type of Object.keys(HOURS_FIELD)) {
      if ((course?.[HOURS_FIELD[type]] ?? 0) > 0 && !types.has(type)) missing.push({ courseCode: course.code, type });
    }
  }
  return missing;
};

// req 29 — what changes when a list of ids is replaced: { added, removed } (ids as strings)
export const diffIds = (currentIds, newIds) => {
  const current = new Set(currentIds.map(String));
  const next = new Set(newIds.map(String));
  return {
    added: [...next].filter((id) => !current.has(id)),
    removed: [...current].filter((id) => !next.has(id)),
  };
};

// req 30 — why this student cannot join the lecture group, or null if they can.
// student: the User document; lectureGroup: { major, semester }
export const assignBlocker = (student, lectureGroup) => {
  if (student.role !== 'student') return 'is not a student';
  if (student.studentType !== 'normal') return 'is not a normal student';
  if (student.isActive === false) return 'has a deactivated account';
  if (student.major !== lectureGroup.major) {
    return `is in ${student.major}, but the group is for ${lectureGroup.major}`;
  }
  if (student.currentSemester !== lectureGroup.semester) {
    return `is in semester ${student.currentSemester}, but the group is for semester ${lectureGroup.semester}`;
  }
  return null;
};

// req 30 — remaining seats are computed, never stored (convention #5)
export const remainingSeats = (slot) => Math.max(0, slot.maxCapacity - slot.assignedCount);
export const hasFreeSeat = (slot) => remainingSeats(slot) > 0;

// reqs 33, 34 — course codes compared ignoring case and extra spaces ("csen  102" = "CSEN 102")
// ("csen102" works too: the same forms the course catalogue accepts)
export const normalizeCourseCode = (code) => {
  const text = String(code).trim().replace(/\s+/g, ' ').toUpperCase();
  const parts = text.match(/^([A-Z]+) ?(\d+)$/);
  return parts ? `${parts[1]} ${parts[2]}` : text;
};

// req 33 — the student's slots for one course
export const slotsForCourse = (slots, courseCode) => {
  const wanted = normalizeCourseCode(courseCode);
  return slots.filter((slot) => slot.courseCode && normalizeCourseCode(slot.courseCode) === wanted);
};

// req 33 — lectures first, then tutorials, then labs; each by group number, day and start time
const TYPE_ORDER = [SLOT_TYPES.LECTURE, SLOT_TYPES.TUTORIAL, SLOT_TYPES.LAB];
export const sortCourseSlots = (slots) =>
  [...slots].sort((a, b) =>
    TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) ||
    a.groupNumber - b.groupNumber ||
    DAYS.indexOf(a.day) - DAYS.indexOf(b.day) ||
    toMinutes(a.startTime) - toMinutes(b.startTime));

// req 34 — the distinct course codes in a list of slots
export const courseCodeSet = (slots) =>
  new Set(slots.filter((slot) => slot.courseCode).map((slot) => normalizeCourseCode(slot.courseCode)));

// req 34 — exactly the same courses: nothing extra, nothing missing
export const sameCourseSet = (a, b) => {
  if (a.size !== b.size) return false;
  for (const code of a) {
    if (!b.has(code)) return false;
  }
  return true;
};

// req 49 — the downloaded schedule is the same weekly grid as the screen and the print
// (client WeeklySchedule): the six days down the side, the five GUC periods across the top.
const DAY_LABELS = { Sat: 'Saturday', Sun: 'Sunday', Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday' };
const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th'];
export const dayName = (day) => DAY_LABELS[day] ?? day;

// periods: the GUC periods ({ number, startTime, endTime }). A slot belongs to the period it
// starts in; one that starts at another time is listed under the grid instead (otherSlots).
export const weekGrid = (slots, periods) => {
  const periodOf = (slot) => periods.find((period) => period.startTime === slot.startTime) ?? null;
  const placed = slots.filter((slot) => DAYS.includes(slot.day) && periodOf(slot));
  return {
    columns: periods.map((period, i) => ({
      title: ORDINALS[i] ?? `Period ${period.number}`,
      subtitle: `${period.startTime}-${period.endTime}`,
    })),
    rows: DAYS.map((day) => ({
      label: DAY_LABELS[day],
      cells: periods.map((period) => placed.filter((slot) => slot.day === day && periodOf(slot) === period)),
    })),
    otherSlots: slots.filter((slot) => !placed.includes(slot)),
  };
};

// reqs 31, 34 — the group label, e.g. "L1/T8"
export const groupLabel = (lectureGroupNum, tutorialNum) => `L${lectureGroupNum}/T${tutorialNum}`;

// req 62 — why a draft schedule can't be opened for this student, or null when it can
export const draftBlocker = (student, schedule) => {
  if (!student || student.role !== 'student') return 'not a student';
  if (student.studentType !== 'advising') return 'is not an advising student';
  if (!student.isActive) return 'has a deactivated account';
  if (schedule && schedule.status !== 'Draft') return `already has a schedule in status ${schedule.status}`;
  return null;
};

// req 62 — may this user open a draft for this student? A coordinator may for any advising
// student; an advisor only for the students assigned to them
export const canOpenDraft = (viewer, student) => {
  if (viewer.role === 'coordinator') return true;
  return viewer.role === 'advisor' && String(student.advisorId) === String(viewer.id);
};
// req 81 — why this advising schedule cannot be processed yet; [] when it can.
// facts: { pendingSlotChanges, unresolvedExtraHours, unresolvedPaymentChoice, pendingRemovals }
export function processBlockers(schedule, facts = {}) {
  // Wrong kind of schedule or wrong status: the other checks don't matter, so this is the only reason
  if (schedule.studentType !== 'advising') {
    return ['Only advising students\' schedules are processed this way'];
  }
  if (schedule.status !== 'Ready for Student Review') {
    return [`Only a schedule marked Ready for Student Review can be processed; this one is ${schedule.status}`];
  }

  // Something still waiting for a decision: list every one, so the advisor sees all at once
  const reasons = [];
  const { pendingSlotChanges = 0, unresolvedExtraHours = false, unresolvedPaymentChoice = false, pendingRemovals = 0 } = facts;
  if (pendingSlotChanges > 0) {
    reasons.push(`${pendingSlotChanges} slot-change request(s) are still pending; approve or reject them first`);
  }
  if (unresolvedExtraHours) {
    reasons.push('An extra-hours request is still waiting for the Coordinator\'s approval');
  }
  if (unresolvedPaymentChoice) {
    reasons.push('The student has not chosen how to pay for the approved extra hours yet');
  }
  if (pendingRemovals > 0) {
    reasons.push(`${pendingRemovals} mandatory-course removal request(s) are still waiting for approval`);
  }
  return reasons;
}

// req 82 — why this schedule cannot be reopened; [] when it can
export function reopenBlockers(schedule) {
  if (schedule.studentType !== 'advising') {
    return ["Only advising students' schedules can be reopened"];
  }
  if (schedule.status !== 'Processed') {
    return [`Only a Processed schedule can be reopened; this one is ${schedule.status}`];
  }
  return [];
}
