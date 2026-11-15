// Rules: pure business functions with no database access

const ABSENCE_GRADE = 'FA';
const PROBATION = 'probation';

// --- Req 69: the mandatory list after approved removals -----------------------
// Shared contract: what a student must take is the req 61 candidates minus every course the
// Coordinator approved for removal. Does not change the input.
export function getMandatoryCourses({ candidates, approvedRemovalCodes = [] }) {
  const removed = new Set(approvedRemovalCodes);
  return candidates.filter((course) => !removed.has(course.courseCode));
}

// --- Req 59: credit-hour allowance -------------------------------------------
// Shared contract: Teams 2 and 4 import calcAllowance and canIncreaseAllowance.

// Standard hours per term by semester, first band that matches wins. No advising student is in
// their first year, so semesters 1 and 2 have no allowance.
export const STANDARD_ALLOWANCE = [
  { fromSemester: 8, hours: 24 },
  { fromSemester: 7, hours: 28 },
  { fromSemester: 5, hours: 30 },
  { fromSemester: 3, hours: 34 },
];
// Probation students receive 25% fewer hours, rounded up (34 -> 26, 30 -> 23)
export const PROBATION_FACTOR = 0.75;

// Standard hours for a semester, or null when the semester has none (1, 2) or is not valid
export function calcStandardAllowance(semester) {
  if (!Number.isInteger(semester) || semester < 1) return null;
  return STANDARD_ALLOWANCE.find((band) => semester >= band.fromSemester)?.hours ?? null;
}

// Hours the student may take this term: the standard hours, reduced on probation
export function calcAllowance(semester, academicStanding) {
  const standard = calcStandardAllowance(semester);
  if (standard == null) return null;
  return academicStanding === PROBATION ? Math.ceil(standard * PROBATION_FACTOR) : standard;
}

// Probation students cannot receive more hours than their allowance
export function canIncreaseAllowance(academicStanding) {
  return academicStanding !== PROBATION;
}

// --- Req 59: bachelor-project eligibility ------------------------------------

// English courses, by the subject part of the code: AS 102, CPS 402, RPW 401, SM 101
export const ENGLISH_CODE_PREFIXES = ['AS', 'CPS', 'RPW', 'SM'];
// Every course recommended up to this semester must be completed
export const BACHELOR_LAST_SEMESTER = 6;
// Up to this many failed (not absent) courses from those semesters are still allowed
export const BACHELOR_MAX_FAILED = 2;

export function isEnglishCourse(code) {
  return ENGLISH_CODE_PREFIXES.includes(String(code).trim().split(/\s+/)[0]);
}

const toCourse = (course) => ({ courseCode: course.code, courseName: course.name, creditHours: course.creditHours });

// curriculum: catalogue courses of the student's major ({ code, name, creditHours, recommendedSemester });
// passedCodes: codes whose latest attempt passed; failed: latest non-passing attempts ({ courseCode, grade }).
// A failed course (F, FF) from semesters 1-6 counts toward the allowance of two; an absence (FA) or a
// course never taken blocks eligibility, and every English course must be passed.
export function isBachelorEligible({ curriculum, passedCodes, failed }) {
  const passed = new Set(passedCodes);
  const failedGrade = new Map(failed.map((attempt) => [attempt.courseCode, attempt.grade]));
  const notPassed = (course) => !passed.has(course.code);

  const earlyCourses = curriculum.filter(
    (course) =>
      !isEnglishCourse(course.code) &&
      course.recommendedSemester != null &&
      course.recommendedSemester <= BACHELOR_LAST_SEMESTER &&
      notPassed(course)
  );
  const isCountedFail = (course) =>
    failedGrade.has(course.code) && failedGrade.get(course.code) !== ABSENCE_GRADE;

  const failedCourses = earlyCourses.filter(isCountedFail).map(toCourse);
  const incompleteCourses = earlyCourses.filter((course) => !isCountedFail(course)).map(toCourse);
  const missingEnglish = curriculum
    .filter((course) => isEnglishCourse(course.code) && notPassed(course))
    .map(toCourse);

  return {
    eligible:
      incompleteCourses.length === 0 &&
      failedCourses.length <= BACHELOR_MAX_FAILED &&
      missingEnglish.length === 0,
    failedCourses,
    incompleteCourses,
    missingEnglish,
  };
}

// Req 61: courses the student must take again, sorted by course code.
// failed: latest non-passing attempt per course; attemptedCodes: every course with any attempt;
// currentCodes: courses registered this term; curriculum: catalogue courses of the student's major.
export function listMandatoryCandidates({ failed, attemptedCodes, currentCodes, curriculum, currentSemester }) {
  const current = new Set(currentCodes);
  const attempted = new Set(attemptedCodes);

  const failedOrAbsent = failed
    .filter((attempt) => !current.has(attempt.courseCode))
    .map((attempt) => ({
      courseCode: attempt.courseCode,
      courseName: attempt.courseName,
      creditHours: attempt.creditHours,
      reason: attempt.grade === ABSENCE_GRADE ? 'unattended' : 'failed',
      lastAttempt: {
        academicYear: attempt.academicYear,
        season: attempt.season,
        attempt: attempt.attempt,
        grade: attempt.grade,
      },
    }));

  const neverTaken = curriculum
    .filter(
      (course) =>
        course.courseType !== 'elective' &&
        // Courses with no recommended semester (e.g. language courses) are never "earlier"
        course.recommendedSemester != null &&
        course.recommendedSemester < currentSemester &&
        !attempted.has(course.code) &&
        !current.has(course.code)
    )
    .map((course) => ({
      courseCode: course.code,
      courseName: course.name,
      creditHours: course.creditHours,
      reason: 'unattended',
      lastAttempt: null,
    }));

  return [...failedOrAbsent, ...neverTaken].sort((a, b) => a.courseCode.localeCompare(b.courseCode));
}

// --- Graduating within one year (used by the extra-hours request, req 83) ---
// Written by Team 2 for the Shared Contracts; reviewed by Team 5 (tests in advising.rules.test.js).

// True when the student is in the last year of their programme: their current semester is the
// final recommended semester of their major's curriculum, or the one before it (or later).
// curriculum: [{ recommendedSemester }] as returned by academic-records' findCurriculum
export function isGraduatingWithinYear(currentSemester, curriculum) {
  const semesters = curriculum.map((course) => course.recommendedSemester).filter(Number.isInteger);
  if (!semesters.length) return false;
  return currentSemester >= Math.max(...semesters) - 1;
}
