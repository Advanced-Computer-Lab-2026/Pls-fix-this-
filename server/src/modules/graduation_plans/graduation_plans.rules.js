// Rules: pure graduation-plan rules, no database access

// Draft: private to the creating Advisor (106). Submitted: read-only, awaiting the Coordinator (107).
// Accepted: visible to the student (113-114). A rejected plan goes back to Draft (113).
export const PLAN_STATUSES = ['Draft', 'Submitted', 'Accepted'];

// Only a draft can be changed by its Advisor (104, 105); a submitted plan is read-only (107)
export const isDraft = (plan) => plan.status === 'Draft';

// Every student must complete at least this many electives in total, chosen from the catalogue's
// electives (the pool can change). Taking more is allowed.
export const REQUIRED_ELECTIVES = 4;

// Seasons inside one academic year, in date order. Summer is one term split into two rounds;
// a student may take courses in either or both rounds.
export const PLAN_SEASONS = ['Winter', 'Spring', 'Summer Round 1', 'Summer Round 2'];

// How many terms (Winter, Spring, Summer) a plan covers: the next three after the current one
const PLAN_TERM_COUNT = 3;

// "Summer Round 1" -> "Summer"; the course catalogue only knows Winter, Spring and Summer
export const termOf = (season) => (season.startsWith('Summer') ? 'Summer' : season);

export const seasonLabel = ({ season, academicYear }) => `${season} ${academicYear}`;

function nextAcademicYear(academicYear) {
  const [first, second] = academicYear.split('/').map(Number);
  return `${first + 1}/${second + 1}`;
}

// The term a plan is counted from: the newest term that has already started (the running one,
// or the last one before a break). terms: { academicYear, season, startDate }. null if none started.
export function pickCurrentTerm(terms, now = new Date()) {
  const started = terms.filter((term) => new Date(term.startDate) <= now);
  started.sort((a, b) => new Date(b.startDate) - new Date(a.startDate));
  return started[0] ?? null;
}

// The plan's places, in date order: the next Winter, Spring and Summer after the current term,
// with Summer as its two rounds. e.g. during Winter 2026/2027:
// Spring 2026/2027, Summer Round 1 2026/2027, Summer Round 2 2026/2027, Winter 2027/2028
export function nextPlanTerms(current) {
  const currentTerm = termOf(current.season);
  const places = [];
  const terms = new Set();
  let academicYear = current.academicYear;
  let index = PLAN_SEASONS.indexOf(current.season);

  for (;;) {
    index += 1;
    if (index === PLAN_SEASONS.length) {
      index = 0;
      academicYear = nextAcademicYear(academicYear);
    }
    const season = PLAN_SEASONS[index];
    // During Summer Round 1, Round 2 is still the running Summer, not a next term
    if (academicYear === current.academicYear && termOf(season) === currentTerm) continue;

    const term = `${termOf(season)} ${academicYear}`;
    if (!terms.has(term)) {
      if (terms.size === PLAN_TERM_COUNT) return places;
      terms.add(term);
    }
    places.push({ academicYear, season });
  }
}

// The plan's terms for the credit-hour limit (both Summer rounds share one limit), each with the
// semester the student will be in. Winter and Spring each move the student up one semester;
// Summer keeps the semester of the regular term before it. Each term's hours then come from
// req 59's calcAllowance (advising.rules.js) for that semester.
export function planHourTerms(places, currentSemester) {
  const terms = [];
  let semester = currentSemester;
  for (const place of places) {
    const name = `${termOf(place.season)} ${place.academicYear}`;
    let term = terms.find((t) => t.name === name);
    if (!term) {
      if (termOf(place.season) !== 'Summer') semester += 1;
      term = { name, academicYear: place.academicYear, seasons: [], semester };
      terms.push(term);
    }
    term.seasons.push(place.season);
  }
  return terms;
}

// Whether the catalogue offers a course in a plan season (a Summer course runs in either round)
export const isOfferedIn = (course, season) => course.offeringSeasons.includes(termOf(season));

// Electives the plan still has to place to reach the REQUIRED_ELECTIVES minimum
export const electivesStillNeeded = (passedElectives) => Math.max(REQUIRED_ELECTIVES - passedElectives, 0);

// Checks every placed course (reqs 103-104). Completeness is NOT checked here: an unfinished plan
// is a valid draft, and submission (107) checks that every remaining course is placed.
//   assignments:      [{ courseCode, season }] from the Advisor
//   places:           nextPlanTerms(), in date order
//   remainingCourses: [{ code, creditHours, courseType, offeringSeasons, prerequisites: [{ code }] }]
//   passedCodes / currentCodes: courses passed, and registered in the running term (count as passed)
//   hourLimits:       [{ name, seasons, maxHours }], one per planHourTerms() term
// Returns a list of error messages; empty means the placements are valid.
export function checkPlacements({
  assignments,
  places,
  remainingCourses,
  passedCodes,
  currentCodes,
  hourLimits,
}) {
  const errors = [];
  const remaining = new Map(remainingCourses.map((course) => [course.code, course]));
  const placeIndex = new Map(places.map((place, i) => [place.season, i]));
  const done = new Set([...passedCodes, ...currentCodes]);
  const placedAt = new Map(); // courseCode -> index in places

  for (const { courseCode, season } of assignments) {
    if (placedAt.has(courseCode)) {
      errors.push(`${courseCode} is assigned more than once`);
    } else if (!remaining.has(courseCode)) {
      errors.push(`${courseCode} is not a remaining course for this student`);
    } else if (!placeIndex.has(season)) {
      errors.push(`${season} is not one of the plan's terms`);
    } else {
      placedAt.set(courseCode, placeIndex.get(season));
    }
  }

  for (const [code, index] of placedAt) {
    const course = remaining.get(code);
    const where = seasonLabel(places[index]);
    if (!isOfferedIn(course, places[index].season)) {
      const offered = course.offeringSeasons.join(', ') || 'no season';
      errors.push(`${code} is not offered in ${where} (offered in: ${offered})`);
    }
    for (const { code: prerequisite } of course.prerequisites) {
      if (done.has(prerequisite)) continue;
      const prerequisiteIndex = placedAt.get(prerequisite);
      if (prerequisiteIndex === undefined) {
        errors.push(`${code} requires ${prerequisite}, which is not passed or assigned to an earlier term`);
      } else if (prerequisiteIndex >= index) {
        errors.push(`${code} in ${where} must come after its prerequisite ${prerequisite}`);
      }
    }
  }

  for (const { name, seasons, maxHours } of hourLimits) {
    const hours = sumHours(
      [...placedAt].filter(([, index]) => seasons.includes(places[index].season)).map(([code]) => remaining.get(code))
    );
    if (hours > maxHours) errors.push(`${name} has ${hours} credit hours, above its limit of ${maxHours}`);
  }

  return errors;
}

export const sumHours = (courses) => courses.reduce((sum, course) => sum + course.creditHours, 0);

// Req 107: whether a plan is complete enough to submit (placements are checked separately).
// Every remaining core / huma course must be assigned, and the student must reach
// REQUIRED_ELECTIVES. The one exception: the only unassigned course is a failed one (F, FF or FA)
// covered by an approved exit exam.
//   approvedExitExamCodes: failed courses with an approved exit-exam request (Team 2)
// Returns the reasons the plan cannot be submitted; empty means it can.
export function checkComplete({ assignments, remainingCourses, failedCodes, passedElectives, approvedExitExamCodes }) {
  const errors = [];
  const placed = new Set(assignments.map((a) => a.courseCode));
  const unassigned = remainingCourses.filter((c) => c.courseType !== 'elective' && !placed.has(c.code));

  const coveredByExitExam =
    unassigned.length === 1 &&
    failedCodes.includes(unassigned[0].code) &&
    approvedExitExamCodes.includes(unassigned[0].code);
  if (unassigned.length && !coveredByExitExam) {
    const codes = unassigned.map((c) => c.code).join(', ');
    errors.push(`Every remaining course must be assigned to a term; not assigned: ${codes}`);
  }

  const placedElectives = remainingCourses.filter((c) => c.courseType === 'elective' && placed.has(c.code)).length;
  if (passedElectives + placedElectives < REQUIRED_ELECTIVES) {
    errors.push(
      `At least ${REQUIRED_ELECTIVES} electives are required; the student has passed ${passedElectives} ` +
        `and the plan assigns ${placedElectives}`
    );
  }
  return errors;
}

// The single unassigned failed course a submission could leave to an exit exam, or null
export function exitExamCandidate({ assignments, remainingCourses, failedCodes }) {
  const placed = new Set(assignments.map((a) => a.courseCode));
  const unassigned = remainingCourses.filter((c) => c.courseType !== 'elective' && !placed.has(c.code));
  return unassigned.length === 1 && failedCodes.includes(unassigned[0].code) ? unassigned[0].code : null;
}

// Req 106: who may see a plan. A draft is private to the Advisor who created it. Once submitted,
// that Advisor and every Coordinator see it (110); once accepted, the student too (114).
//   viewer: { id, role }; plan: { createdBy, student, status }
export function canViewPlan(viewer, plan) {
  if (viewer.role === 'advisor' && String(plan.createdBy) === String(viewer.id)) return true;
  if (isDraft(plan)) return false;
  if (viewer.role === 'coordinator') return true;
  return viewer.role === 'student' && plan.status === 'Accepted' && String(plan.student) === String(viewer.id);
}

// Graduation plans are for students with two semesters and one Summer left: their remaining
// courses must be able to fit in the plan's terms. These are the checks a plan can never get
// around (not a full search of every arrangement; prerequisites are checked when courses are placed):
//   - every remaining core / huma course is offered in at least one plan term
//   - enough electives are offered in the plan terms to reach REQUIRED_ELECTIVES
//   - courses that fit only one term stay within that term's credit-hour limit
//   - all remaining hours (plus the electives still needed) stay within the terms' total limit
// Same inputs as checkPlacements. Returns the reasons the student cannot; empty means they can.
export function checkGraduatingWithinYear({ remainingCourses, passedElectives, hourLimits }) {
  const reasons = [];
  // The credit-hour terms a course could be placed in
  const termsFor = (course) => hourLimits.filter((limit) => limit.seasons.some((s) => isOfferedIn(course, s)));
  const required = remainingCourses.filter((c) => c.courseType !== 'elective');
  const placeable = required.filter((c) => termsFor(c).length > 0);
  const offeredElectives = remainingCourses.filter((c) => c.courseType === 'elective' && termsFor(c).length > 0);
  const needed = electivesStillNeeded(passedElectives);

  const notOffered = required.filter((c) => termsFor(c).length === 0);
  if (notOffered.length) {
    reasons.push(`${notOffered.map((c) => c.code).join(', ')} not offered in any of the plan's terms`);
  }
  if (offeredElectives.length < needed) {
    reasons.push(`${needed} more elective(s) are needed but only ${offeredElectives.length} are offered in the plan's terms`);
  }
  for (const limit of hourLimits) {
    const onlyHere = placeable.filter((c) => {
      const terms = termsFor(c);
      return terms.length === 1 && terms[0].name === limit.name;
    });
    const hours = sumHours(onlyHere);
    if (hours > limit.maxHours) {
      reasons.push(`${limit.name} needs ${hours} credit hours of courses offered only then, above its limit of ${limit.maxHours}`);
    }
  }
  const cheapestElectives = [...offeredElectives].sort((a, b) => a.creditHours - b.creditHours).slice(0, needed);
  const total = sumHours(placeable) + sumHours(cheapestElectives);
  const capacity = hourLimits.reduce((sum, limit) => sum + limit.maxHours, 0);
  if (total > capacity) {
    reasons.push(`The remaining courses need at least ${total} credit hours, more than the ${capacity} allowed in the plan's terms`);
  }
  return reasons;
}
