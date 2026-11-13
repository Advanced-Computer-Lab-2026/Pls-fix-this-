// Rules: pure business functions with no database access (advising students' draft schedules)
// Same input always gives the same output. No await, no req/res.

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

// req 71 — why this course can't be added to the draft, or null when it can.
// Returns { status, message } so the service knows which error to throw.
//   schedule:       the student's schedule in the term, or null
//   eligible:       Team 3's answer for the student and term (req 70): { courses, excluded }
//   courseId, courseCode, offeringId: the picked offering and its course
//   draftCourseIds: the courses already in the draft
export function addCourseBlocker({ schedule, eligible, courseId, courseCode, offeringId, draftCourseIds }) {
  if (!schedule) {
    return { status: 404, message: 'The student has no draft schedule for this term; open the draft first' };
  }
  if (schedule.status !== 'Draft') {
    return { status: 409, message: `The schedule is ${schedule.status}; courses can only be added to a Draft` };
  }
  if (draftCourseIds.some((id) => String(id) === String(courseId))) {
    return { status: 409, message: `${courseCode} is already in the draft` };
  }

  const course = eligible.courses.find((c) => c.courseCode === courseCode);
  if (!course) {
    const excluded = eligible.excluded.find((c) => c.courseCode === courseCode);
    const why = excluded ? excluded.reasons.join('; ') : "it is not in the curriculum of the student's major";
    return { status: 400, message: `${courseCode} cannot be added: ${why}` };
  }
  if (!course.offerings.some((o) => String(o.offeringId) === String(offeringId))) {
    return { status: 400, message: `This offering of ${courseCode} is not a published offering in this term` };
  }
  return null;
}
