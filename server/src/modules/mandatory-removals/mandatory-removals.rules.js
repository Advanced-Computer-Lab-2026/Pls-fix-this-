// Rules: pure business functions with no database access (mandatory-course removal, reqs 64-69)

export const REMOVAL_REASONS = ['first_makeup', 'second_makeup', 'over_157_hours', 'restricted_pair'];
export const REMOVAL_STATUSES = ['Pending', 'Approved', 'Rejected'];
// The Coordinator's decision (req 69)
export const DECISIONS = ['Approved', 'Rejected'];
export const NOTE_MAX_LENGTH = 1000;
// A course with a request in one of these states cannot be requested again
export const OPEN_STATUSES = ['Pending', 'Approved'];

// Deferral is allowed once the student has completed MORE than this many hours
export const DEFERRAL_MIN_HOURS = 157;
// Makeup exams are offered after a failed exam (F, FF), never after an absence (FA)
const MAKEUP_GRADES = ['F', 'FF'];
// A second makeup only for a student with one or two failed courses
const SECOND_MAKEUP_MAX_FAILED = 2;
// Restricted pairs are CS (CSEN, CSIS), Math (MATH) or Physics (PHYS, PHYSp, PHYSt) courses
const RESTRICTED_SUBJECT = /^(CSEN|CSIS|MATH|PHYS)/;

export const DETAILS_MIN_LENGTH = 10;
export const DETAILS_MAX_LENGTH = 1000;

const subjectOf = (code) => String(code).trim().split(/\s+/)[0];

export function isRestrictedPairCourse(code) {
  return RESTRICTED_SUBJECT.test(subjectOf(code));
}

// Only the student's assigned Advisor files a removal request. `student.advisorId` may be populated.
export function canRequestRemoval(user, student) {
  if (user?.role !== 'advisor' || !student?.advisorId) return false;
  const advisorId = student.advisorId._id ?? student.advisorId;
  return String(advisorId) === String(user.id);
}

const isMakeupGrade = (attempt) => attempt != null && MAKEUP_GRADES.includes(attempt.grade);

// "FA in the regular exam", "F in the first makeup", or "never taken"
function attemptText(last) {
  if (!last) return 'never taken';
  return `${last.grade}${last.grade === 'FA' ? ' (absent)' : ''} in the ${last.attempt.toLowerCase()}${last.attempt === 'Regular' ? ' exam' : ''}`;
}

// Why a removal reason does not apply, or null when it does.
// course: the mandatory candidate ({ courseCode, lastAttempt: { attempt, grade } | null });
// failedCount: courses whose latest attempt failed; completedHours: hours passed so far;
// pairedCourseCode and pairedCourse (the catalogue course the student still has to take, or null).
export function checkRemovalReason({ reason, course, failedCount, completedHours, pairedCourseCode, pairedCourse }) {
  const last = course.lastAttempt;
  switch (reason) {
    case 'first_makeup':
      return last?.attempt === 'Regular' && isMakeupGrade(last)
        ? null
        : `${course.courseCode} is not eligible for a first makeup: its latest attempt must be a failed regular exam (F or FF), but it is ${attemptText(last)}`;
    case 'second_makeup':
      if (!(last?.attempt === 'First Makeup' && isMakeupGrade(last))) {
        return `${course.courseCode} is not eligible for a second makeup: its latest attempt must be a failed first makeup (F or FF), but it is ${attemptText(last)}`;
      }
      return failedCount >= 1 && failedCount <= SECOND_MAKEUP_MAX_FAILED
        ? null
        : `A second makeup is only available to a student with one or two failed courses (this student has ${failedCount})`;
    case 'over_157_hours':
      return completedHours > DEFERRAL_MIN_HOURS
        ? null
        : `Deferral needs more than ${DEFERRAL_MIN_HOURS} completed hours (this student has ${completedHours})`;
    case 'restricted_pair':
      if (!pairedCourseCode) return 'Choose the course that cannot be taken in the same term';
      if (pairedCourseCode === course.courseCode) return 'The paired course must be a different course';
      if (!isRestrictedPairCourse(course.courseCode) || !isRestrictedPairCourse(pairedCourseCode)) {
        return 'Restricted pairs are only between CS, Math or Physics courses';
      }
      return pairedCourse ? null : `${pairedCourseCode} is not a course this student still has to take`;
    default:
      return `Unknown removal reason ${reason}`;
  }
}

// The courses a restricted pair can use: CS, Math or Physics courses of the student's programme
// that are not passed yet, other than the course itself. curriculum: [{ code, name }].
export function listPairableCourses({ courseCode, curriculum, passedCodes }) {
  const passed = new Set(passedCodes);
  return curriculum
    .filter((c) => c.code !== courseCode && !passed.has(c.code) && isRestrictedPairCourse(c.code))
    .map((c) => ({ courseCode: c.code, courseName: c.name }))
    .sort((a, b) => a.courseCode.localeCompare(b.courseCode));
}

// Every reason for one student and course, in the form's order, with whether it applies and why,
// so the Advisor never has to guess (req 64). Uses checkRemovalReason, the same check a submitted
// request goes through, so the form and the server always agree.
//   pairableCourses: listPairableCourses(...) for the restricted pair
export function describeRemovalReasons({ course, failedCount, completedHours, pairableCourses }) {
  const base = { course, failedCount, completedHours };
  const last = course.lastAttempt;
  return REMOVAL_REASONS.map((reason) => {
    let problem;
    let because;
    if (reason === 'restricted_pair') {
      if (!isRestrictedPairCourse(course.courseCode)) {
        problem = `Only CS, Math or Physics courses can form a restricted pair, and ${course.courseCode} is not one`;
      } else if (!pairableCourses.length) {
        problem = 'The student has no other CS, Math or Physics course still to take';
      }
      because = `${pairableCourses.length} other CS, Math or Physics course(s) still to take; choose the one it clashes with`;
    } else {
      problem = checkRemovalReason({ ...base, reason });
      because = {
        first_makeup: `Latest attempt: ${attemptText(last)}. Every student gets a first makeup`,
        second_makeup: `Latest attempt: ${attemptText(last)}, and the student has ${failedCount} failed course(s)`,
        over_157_hours: `The student has completed ${completedHours} hours (more than ${DEFERRAL_MIN_HOURS})`,
      }[reason];
    }
    return { reason, applicable: !problem, explanation: problem ?? because };
  });
}
