// Rules: pure exit-exam checks. Plain input in, answer out; no database, no HTTP.

// Request statuses (Shared Contracts: exit-exam requests, owned by Team 2)
export const DECISIONS = ['Pending', 'Approved', 'Rejected'];
// What the Coordinator may decide (req 109)
export const COORDINATOR_DECISIONS = ['Approved', 'Rejected'];

// Req 108: why the course cannot be placed in the next Winter, Spring or Summer term
export const REASONS = {
  not_offered: 'The course is not offered in the next Winter, Spring or Summer term',
  no_valid_placement: 'No valid placement remains in the next Winter, Spring or Summer term',
  other: 'Other reason (see the explanation)',
};
export const REASON_CODES = Object.keys(REASONS);
export const reasonLabel = (reason) => REASONS[reason] ?? reason;

// The student's remaining failed courses: the latest attempt failed (F, FF or FA) and the student
// is not taking the course again this term.
//   failed: academic-record entries whose latest attempt failed [{ courseCode, ... }]
//   currentCodes: codes of the courses the student is registered in now
export function remainingFailedCourses(failed, currentCodes) {
  const current = new Set(currentCodes);
  return failed.filter((entry) => !current.has(entry.courseCode));
}

// Req 108: why an exit exam cannot be requested for this course, or null when it can.
// It is only for a student with exactly ONE remaining failed course, and it must be that course.
export function exitExamRefusal(remainingFailed, courseCode) {
  if (remainingFailed.length === 0) return 'The student has no remaining failed course';
  if (remainingFailed.length > 1) {
    const codes = remainingFailed.map((entry) => entry.courseCode).join(', ');
    return `An exit exam is only possible when exactly one failed course remains; the student has ${remainingFailed.length} (${codes})`;
  }
  const [only] = remainingFailed;
  if (only.courseCode !== courseCode) {
    return `${courseCode} is not the student's remaining failed course (${only.courseCode} is)`;
  }
  return null;
}

// Req 109: the notification for the student and the requesting Advisor
export function buildDecisionNotification(decision, courseCode, note) {
  if (decision === 'Approved') {
    return {
      title: 'Exit-exam request approved',
      message: `The exit-exam request for ${courseCode} was approved; the graduation plan may represent the course by an exit exam. Note: ${note}`,
    };
  }
  return {
    title: 'Exit-exam request rejected',
    message: `The exit-exam request for ${courseCode} was rejected; the course must be placed in a valid term before the graduation plan is submitted. Note: ${note}`,
  };
}

const OBJECT_ID = /^[a-f\d]{24}$/i;

// hasApprovedExitExam: the course is given by its id or by its code (e.g. "CSEN 401")
export const courseMatch = (course) =>
  OBJECT_ID.test(String(course)) ? { course: String(course) } : { courseCode: String(course).trim() };
