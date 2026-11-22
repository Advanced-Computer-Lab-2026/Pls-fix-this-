// Rules: pure business functions with no database access (advising students' draft schedules)
// Same input always gives the same output. No await, no req/res.

// The statuses in which a draft's courses may still change: a new Draft, or a processed schedule
// the advisor reopened (req 82). The same list Team 3 uses for slots (reqs 76-78).
export const EDITABLE_STATUSES = ['Draft', 'Reopened'];

// req 62 — why a draft can't be created for this student in this term, or null when it can.
// Only active advising students get a draft, and only one schedule per student per term.
export const draftBlocker = (student, schedule) => {
  if (!student || student.role !== 'student') return 'not a student';
  if (student.studentType !== 'advising') return 'is not an advising student';
  if (!student.isActive) return 'has a deactivated account';
  if (schedule) return `already has a schedule in this term (status ${schedule.status})`;
  return null;
};

// req 62 — may this user open a draft for this student? A coordinator may for any advising
// student; an advisor only for the students assigned to them
export const canOpenDraft = (viewer, student) => {
  if (viewer.role === 'coordinator') return true;
  return viewer.role === 'advisor' && String(student.advisorId) === String(viewer.id);
};

// reqs 71, 73 — the draft's credit hours, the one calculation both use. allowed is Team 5's
// allowance (req 59), null when the student's semester has none (then there is no limit); extra is
// the student's activated extra hours for the term (Team 2).
//   selected:  hours of every course in the draft (mandatory ones included)
//   limit:     allowed + extra
//   remaining: allowed + extra - selected. It can be negative (e.g. the allowance dropped after
//              courses were added): the draft is then over the limit, shown with overLimit and a
//              warning. Adding a course (req 71) never takes it there.
export function creditHours({ selected, allowed, extra = 0 }) {
  if (allowed == null) {
    return { selected, allowed: null, extra, limit: null, remaining: null, overLimit: false, warning: null };
  }
  const limit = allowed + extra;
  const remaining = limit - selected;
  const overLimit = remaining < 0;
  return {
    selected,
    allowed,
    extra,
    limit,
    remaining,
    overLimit,
    warning: overLimit
      ? `Over the limit by ${-remaining} hour(s): ${selected} selected, ${limit} allowed (${allowed} + ${extra} extra)`
      : null,
  };
}

// req 71 — why this course can't be added to the draft, or null when it can. Checked in this order:
// the draft exists and is editable, the course is not already in it, it is not mandatory (those go
// in through req 63), it is eligible with a published offering in this term (Team 3, req 70), that
// offering is for the student's major, and its hours fit. Returns { status, message } so the
// service knows which error to throw.
//   schedule:       the student's schedule in the term, or null
//   courseId, courseCode, courseHours, offeringId: the picked offering and its course
//   studentMajor:   the student's major, e.g. 'CSEN'
//   draftCourseIds: the courses already in the draft
//   mandatoryCodes: the student's mandatory courses (Team 5, req 61 minus approved removals)
//   eligible:       Team 3's answer for the student and term: { courses, excluded }, each course's
//                   offerings with their eligibleGroups [{ major, semester }]
//   hours:          creditHours(...) for the draft as it is now
export function addCourseBlocker({
  schedule, courseId, courseCode, courseHours, offeringId, studentMajor, draftCourseIds, mandatoryCodes, eligible,
  hours,
}) {
  if (!schedule) {
    return { status: 404, message: 'The student has no draft schedule for this term; create the draft first' };
  }
  if (!EDITABLE_STATUSES.includes(schedule.status)) {
    return { status: 409, message: `The schedule is ${schedule.status}; courses can only be added while it is a Draft` };
  }
  if (draftCourseIds.some((id) => String(id) === String(courseId))) {
    return { status: 409, message: `${courseCode} is already in the draft` };
  }
  if (mandatoryCodes.includes(courseCode)) {
    return { status: 400, message: `${courseCode} is a mandatory course; add it from the mandatory list` };
  }

  const course = eligible.courses.find((c) => c.courseCode === courseCode);
  if (!course) {
    const excluded = eligible.excluded.find((c) => c.courseCode === courseCode);
    const why = excluded ? excluded.reasons.join('; ') : "it is not in the curriculum of the student's major";
    return { status: 400, message: `${courseCode} is not eligible: ${why}` };
  }
  const offering = course.offerings.find((o) => String(o.offeringId) === String(offeringId));
  if (!offering) {
    return { status: 400, message: `This offering of ${courseCode} is not a published offering in this term` };
  }

  // the offering must be for the student's major: Team 3's slot picking (req 76) only offers the
  // student's own major's tutorials and labs, so another major's offering could never be completed
  const forMajor = (o) => (o.eligibleGroups ?? []).some((group) => group.major === studentMajor);
  if (!forMajor(offering)) {
    const majors = [...new Set((offering.eligibleGroups ?? []).map((group) => group.major))].join(' and ');
    const other = course.offerings.some(forMajor)
      ? `pick its ${studentMajor} offering instead`
      : `there is no offering for ${studentMajor} this term`;
    return { status: 400, message: `This offering of ${courseCode} is for ${majors || 'other majors'} only; ${other}` };
  }

  return hoursBlocker({ courseCode, courseHours, hours });
}

// req 71 — the hours part of addCourseBlocker: does a course of courseHours still fit?
function hoursBlocker({ courseCode, courseHours, hours }) {
  if (hours.limit != null) {
    if (hours.remaining <= 0) {
      return {
        status: 400,
        message: `The draft already uses all ${hours.limit} allowed hours (${hours.allowed} allowed + ${hours.extra} extra); no other course can be added without approved extra hours`,
      };
    }
    if (courseHours > hours.remaining) {
      return {
        status: 400,
        message: `${courseCode} (${courseHours} hours) does not fit: ${hours.selected} of ${hours.limit} hours are selected, ${hours.remaining} remain`,
      };
    }
  }
  return null;
}

// req 74 — why the draft can't be saved, or null when it can. Saving checks nothing else: missing
// courses, missing slots and clashes are allowed in a draft (they are only checked at req 80).
// Returns { status, message } like addCourseBlocker.
export function saveBlocker(schedule) {
  if (!schedule) {
    return { status: 404, message: 'The student has no draft schedule for this term; create the draft first' };
  }
  if (!EDITABLE_STATUSES.includes(schedule.status)) {
    return { status: 409, message: `The schedule is ${schedule.status}; only a Draft can be saved` };
  }
  return null;
}

// req 74 — each course in the draft with the slots assigned to it (by course code), so the advisor
// sees which courses still have none. Slots of a course that is not in the list stay out of it.
export function attachSlots(courses, slots) {
  return courses.map((course) => ({
    ...course,
    slots: slots.filter((slot) => slot.courseCode === course.courseCode),
  }));
}

// req 80 — why the schedule can't be marked Ready for Student Review before validating, or null.
// A Draft, or a schedule reopened after processing (req 82), may be marked ready.
export function readyBlocker(schedule) {
  if (!schedule) {
    return { status: 404, message: 'The student has no draft schedule for this term; create the draft first' };
  }
  if (!EDITABLE_STATUSES.includes(schedule.status)) {
    return { status: 409, message: `The schedule is already ${schedule.status}; only a Draft can be marked Ready for Student Review` };
  }
  return null;
}

// req 80 — issues Team 3's validation (req 79) can't see yet, in its format
// { type, severity, courseCode, message }: it works from the slots, while the draft's courses are
// the list built with reqs 63 and 71.
//   courses: the draft's courses (listDraftCourses); slots: the draft's slots (with courseCode)
export function courseListIssues(courses, slots) {
  const issues = [];
  const listed = new Set(courses.map((c) => c.courseCode));
  const withSlots = new Set(slots.map((s) => s.courseCode));
  for (const course of courses) {
    if (!withSlots.has(course.courseCode)) {
      issues.push({
        type: 'missingSlot', severity: 'blocking', courseCode: course.courseCode,
        message: `${course.courseCode} has no lecture, tutorial or lab assigned`,
      });
    }
  }
  for (const code of withSlots) {
    if (!listed.has(code)) {
      issues.push({
        type: 'notInCourseList', severity: 'blocking', courseCode: code,
        message: `${code} has slots but is not in the draft's course list`,
      });
    }
  }
  return issues;
}

// req 80 — the credit-hour issue, from the same calculation as reqs 71 and 73 (allowance plus the
// student's ACTIVE extra hours only: hours approved but not yet paid for can't be used). null when
// within the limit.
export function hoursIssue(hours) {
  if (hours.limit == null) {
    return {
      type: 'creditHours', severity: 'warning', courseCode: null,
      message: `No credit-hour allowance for the student's semester, so the ${hours.selected} selected credit hours were not checked`,
    };
  }
  if (!hours.overLimit) return null;
  return { type: 'creditHours', severity: 'blocking', courseCode: null, message: hours.warning };
}

// req 80 — every issue, split into blocking and warnings. From Team 3's list, two are left out:
//   - its credit-hour check: it counts approved extra hours, and only active ones may be used
//     (hoursIssue replaces it)
//   - "the schedule has no courses yet" when the course list has courses: Team 3 only sees courses
//     that have slots, and courseListIssues already says which courses have none
// hasCourses: whether the draft's course list has any course
export function readinessIssues(validationIssues, extraIssues, { hasCourses = false } = {}) {
  const dropped = (issue) => issue.type === 'creditHours' || (hasCourses && issue.type === 'emptySchedule');
  const kept = validationIssues.filter((issue) => !dropped(issue));
  // Team 3's validation now reads the course list too, and names each missing part ("CSEN 601 has no
  // Tutorial assigned"): our own "has no lecture, tutorial or lab" for that course would repeat it
  const team3Missing = new Set(kept.filter((i) => i.type === 'missingSlot' && i.courseCode).map((i) => i.courseCode));
  const extra = extraIssues.filter((issue) => !(issue.type === 'missingSlot' && team3Missing.has(issue.courseCode)));
  const issues = [...kept, ...extra];
  return {
    blocking: issues.filter((issue) => issue.severity === 'blocking'),
    warnings: issues.filter((issue) => issue.severity !== 'blocking'),
  };
}

// req 72 — why this course can't be removed from the draft, or null when it can. Checked in this
// order: the draft exists and is editable, the course is in it, and it is not mandatory (a
// mandatory course is only removed through a removal request, reqs 64 and 69).
// Returns { status, message } like addCourseBlocker.
//   schedule:    the student's schedule in the term, or null
//   draftCourse: the course's row in the draft, or null when it is not in it
//   courseCode:  for the messages
export function removeCourseBlocker({ schedule, draftCourse, courseCode }) {
  if (!schedule) {
    return { status: 404, message: 'The student has no draft schedule for this term' };
  }
  if (!EDITABLE_STATUSES.includes(schedule.status)) {
    return { status: 409, message: `The schedule is ${schedule.status}; courses can only be removed while it is a Draft` };
  }
  if (!draftCourse) {
    return { status: 404, message: `${courseCode} is not in the draft` };
  }
  if (draftCourse.mandatory) {
    return {
      status: 400,
      message: `${courseCode} is a mandatory course; it can only be removed through a removal request`,
    };
  }
  return null;
}
