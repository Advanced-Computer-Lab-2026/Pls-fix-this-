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
