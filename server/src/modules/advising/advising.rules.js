// Rules: pure business functions with no database access

const ABSENCE_GRADE = 'FA';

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

// --- Allowance and eligibility rules (Shared Contracts: Team 5 owns, Teams 2 and 4 import) ---
// Added by Team 2 for the extra-hours request (req 83) because nothing provided them yet.
// Team 5: please review; change the numbers here and every caller follows.

// Standard credit-hour allowance for a semester: 34 up to semester 4, 30 in 5-6, 28 in 7, 24 after.
// A probation student loses a quarter of it, rounded up.
export function calcAllowance(semester, standing) {
  const base = semester <= 4 ? 34 : semester <= 6 ? 30 : semester === 7 ? 28 : 24;
  return standing === 'probation' ? base - Math.ceil(base * 0.25) : base;
}

// True when the student is in the last year of their programme: their current semester is the
// final recommended semester of their major's curriculum, or the one before it (or later).
// curriculum: [{ recommendedSemester }] as returned by academic-records' findCurriculum
export function isGraduatingWithinYear(currentSemester, curriculum) {
  const semesters = curriculum.map((course) => course.recommendedSemester).filter(Number.isInteger);
  if (!semesters.length) return false;
  return currentSemester >= Math.max(...semesters) - 1;
}
