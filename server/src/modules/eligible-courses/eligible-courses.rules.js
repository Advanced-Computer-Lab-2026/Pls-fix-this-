// Rules: pure business functions with no database access (req 70: eligible courses)
// Same input always gives the same output. No await, no req/res.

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
