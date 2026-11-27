// Rules: pure graduation-plan rules, no database access

// Draft: private to the student's assigned Advisor (106). Submitted: read-only, awaiting the
// Coordinator (107). Accepted: visible to the student (113-114). Rejected: returned to the Advisor
// to correct and resubmit (113); it stays in the lists (110) until it is resubmitted.
export const PLAN_STATUSES = ['Draft', 'Submitted', 'Accepted', 'Rejected'];

// The statuses the lists show and filter by (110-111): everything but a private draft
export const LISTED_STATUSES = ['Submitted', 'Accepted', 'Rejected'];

// Req 113: the Coordinator's decisions on a submitted plan, and the longest response note
export const DECISIONS = ['Accepted', 'Rejected'];
export const NOTE_MAX_LENGTH = 1000;

// A draft is private to the student's assigned Advisor; every other status is in the lists (110)
export const isDraft = (plan) => plan.status === 'Draft';

// The Advisor can change, delete and submit a draft or a rejected plan (104, 105, 107, 113);
// a submitted or accepted plan is read-only
export const EDITABLE_STATUSES = ['Draft', 'Rejected'];
export const isEditable = (plan) => EDITABLE_STATUSES.includes(plan.status);

// Every student must complete at least this many electives in total, chosen from the catalogue's
// electives (the pool can change). Taking more is allowed.
export const REQUIRED_ELECTIVES = 4;

// Students graduate after 10 semesters (Winters and Springs; Summers are additional terms).
// A plan normally runs until this semester; a course placed later means not graduating on time.
export const GRADUATION_SEMESTER = 10;

// How many semesters an Advisor may add after the normal plan
export const MAX_EXTRA_SEMESTERS = 10;

// Seasons inside one academic year, in date order. Summer comes after Spring and is one term split
// into two rounds; a student may take courses in either or both rounds.
export const PLAN_SEASONS = ['Winter', 'Spring', 'Summer Round 1', 'Summer Round 2'];

// "Summer Round 1" -> "Summer"; the course catalogue only knows Winter, Spring and Summer
export const termOf = (season) => (season.startsWith('Summer') ? 'Summer' : season);
const isSummer = (season) => termOf(season) === 'Summer';

// "Spring 2026/2027", "Summer Round 1 2026/2027": one place in a plan
export const seasonLabel = ({ season, academicYear }) => `${season} ${academicYear}`;
// "Summer 2026/2027": the term a place belongs to (both Summer rounds are one term)
export const termName = ({ season, academicYear }) => `${termOf(season)} ${academicYear}`;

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

// Every place after the current term, in date order (Winter, Spring, Summer R1, Summer R2, ...).
// During Summer Round 1, Round 2 still belongs to the running Summer, so it is skipped.
function* placesAfter(current) {
  let academicYear = current.academicYear;
  let index = PLAN_SEASONS.indexOf(current.season);
  for (;;) {
    index += 1;
    if (index === PLAN_SEASONS.length) {
      index = 0;
      academicYear = nextAcademicYear(academicYear);
    }
    const season = PLAN_SEASONS[index];
    if (academicYear === current.academicYear && isSummer(season) && isSummer(current.season)) continue;
    yield { academicYear, season };
  }
}

// The plan's places in date order, each with the semester the student will be in. The plan starts
// at the next term and runs until GRADUATION_SEMESTER: every Winter and Spring is one semester and
// every Spring is followed by its Summer (which keeps that Spring's semester). A student already
// at semester 10 or later gets at least the next semester (or, after a Spring, the Summer that
// follows it). extraSemesters: semesters the Advisor added after that.
// e.g. semester 5 during Winter 2026/2027: Spring 26/27 (6), Summer 26/27 (6), Winter 27/28 (7),
// Spring 27/28 (8), Summer 27/28 (8), Winter 28/29 (9), Spring 28/29 (10), Summer 28/29 (10)
export function planPlaces({ current, currentSemester, extraSemesters = 0 }) {
  // Guards the loop below: a non-number (e.g. "1" from a query string) would never reach its target
  if (!Number.isInteger(currentSemester) || !Number.isInteger(extraSemesters) || extraSemesters < 0) {
    throw new TypeError('currentSemester and extraSemesters must be whole numbers');
  }
  const places = [];
  let semester = currentSemester;
  let semesters = 0;
  let target = null;
  for (const place of placesAfter(current)) {
    if (target === null) {
      // A plan that starts with a regular term always has at least that semester
      const minimum = isSummer(place.season) ? 0 : 1;
      target = Math.max(GRADUATION_SEMESTER - currentSemester, minimum) + extraSemesters;
    }
    if (!isSummer(place.season)) {
      if (semesters === target) return places;
      semesters += 1;
      semester += 1;
    }
    places.push({ ...place, semester });
  }
  return places; // never reached: the generator does not end
}

// The plan's terms for the credit-hour limit (both Summer rounds share one limit), each with its
// semester. Each term's hours then come from req 59's calcAllowance (advising.rules.js).
export function planHourTerms(places) {
  const terms = [];
  for (const place of places) {
    const name = termName(place);
    let term = terms.find((t) => t.name === name);
    if (!term) {
      term = { name, academicYear: place.academicYear, places: [], semester: place.semester };
      terms.push(term);
    }
    term.places.push(seasonLabel(place));
  }
  return terms;
}

// Whether the catalogue offers a course in a plan season (a Summer course runs in either round)
export const isOfferedIn = (course, season) => course.offeringSeasons.includes(termOf(season));

// Electives the plan still has to place to reach the REQUIRED_ELECTIVES minimum
export const electivesStillNeeded = (passedElectives) => Math.max(REQUIRED_ELECTIVES - passedElectives, 0);

export const sumHours = (courses) => courses.reduce((sum, course) => sum + course.creditHours, 0);

// ---------- The bachelor semester ----------
// The bachelor project is the catalogue course BACH 800. A student who has not passed it yet must
// place it in a Winter or Spring term of the plan (usually semester 8, but any later one works):
// that term is the bachelor semester. Besides the project the student may take up to four courses
// there: at most 2 core courses and 2 humanities, nothing else (no electives, no English courses).
// That term has no credit-hour limit: its courses are extra hours (req 60).
export const BACHELOR_PROJECT_CODE = 'BACH 800';
export const BACHELOR_SEASONS = ['Winter', 'Spring'];
export const BACHELOR_USUAL_SEMESTER = 8;
export const BACHELOR_MAX_HUMA = 2;
export const BACHELOR_MAX_CORE = 2;
// The humanities a bachelor student may take: German (DE), Seminar and Project Management (HUMA),
// Introduction to Management (MNGT)
const BACHELOR_HUMA_PREFIXES = ['DE', 'HUMA', 'MNGT'];

const codePrefix = (code = '') => (/^[A-Za-z]+/.exec(String(code).trim())?.[0] ?? '').toUpperCase();
export const isBachelorHuma = (code) => BACHELOR_HUMA_PREFIXES.includes(codePrefix(code));
export const isBachelorProject = (code) => String(code).trim().toUpperCase() === BACHELOR_PROJECT_CODE;

// The bachelor semester: the term the bachelor project is placed in, or null
export function bachelorTermOf(assignments) {
  const project = assignments.find((a) => isBachelorProject(a.courseCode));
  return project ? { academicYear: project.academicYear, season: project.season } : null;
}

// The term suggested for the bachelor project: the Winter or Spring term in which the student is in
// semester 8, or null when the plan has none
export function suggestBachelorTerm(places) {
  const place = places.find((p) => BACHELOR_SEASONS.includes(p.season) && p.semester === BACHELOR_USUAL_SEMESTER);
  return place ? { academicYear: place.academicYear, season: place.season } : null;
}

const sameTerm = (a, b) => Boolean(a && b) && a.academicYear === b.academicYear && a.season === b.season;
export const isBachelorPlace = (place, bachelorTerm) => sameTerm(place, bachelorTerm);

// The courses that are done before the bachelor semester: passed, taken this term, or placed in a
// plan term before it
export function doneBeforeBachelor({ bachelorTerm, assignments, places, passedCodes, currentCodes }) {
  const index = places.findIndex((p) => sameTerm(p, bachelorTerm));
  const before = new Set(places.slice(0, Math.max(index, 0)).map(seasonLabel));
  return [...new Set([...passedCodes, ...currentCodes, ...assignments.filter((a) => before.has(seasonLabel(a))).map((a) => a.courseCode)])];
}

// What the bachelor semester breaks, as messages: it must be a Winter or Spring term of the plan,
// holding only humanities (at most 2) and core courses (at most 2)
//   remainingCourses: [{ code, courseType }] to tell core courses from the rest
// A short course list for messages: "A, B and C", or "A, B, C, D and 12 more" when it is long
export function shortList(codes, max = 4) {
  if (codes.length <= 1) return codes.join('');
  // "and 1 more" saves nothing: one over the limit is still listed in full
  if (codes.length <= max + 1) return `${codes.slice(0, -1).join(', ')} and ${codes[codes.length - 1]}`;
  return `${codes.slice(0, max).join(', ')} and ${codes.length - max} more`;
}

export function checkBachelorTerm({ bachelorTerm, assignments, places, remainingCourses = [] }) {
  if (!bachelorTerm) return [];
  const label = seasonLabel(bachelorTerm);
  if (!BACHELOR_SEASONS.includes(bachelorTerm.season)) return [`The bachelor semester must be a Winter or Spring term, not ${label}`];
  if (!places.some((p) => sameTerm(p, bachelorTerm))) return [`The bachelor semester ${label} is not one of the plan's terms`];

  const typeOf = new Map(remainingCourses.map((c) => [c.code, c.courseType]));
  const codes = assignments
    .filter((a) => sameTerm(a, bachelorTerm) && !isBachelorProject(a.courseCode))
    .map((a) => a.courseCode);
  const huma = codes.filter(isBachelorHuma);
  const core = codes.filter((code) => !isBachelorHuma(code) && typeOf.get(code) === 'core');
  const notAllowed = codes.filter((code) => !isBachelorHuma(code) && typeOf.get(code) !== 'core');
  const errors = [];
  if (notAllowed.length) {
    errors.push(
      `Only core courses and humanities can go in the bachelor semester (${label}): move ${shortList(notAllowed)} to another term`
    );
  }
  if (huma.length > BACHELOR_MAX_HUMA) {
    errors.push(`Too many humanities in the bachelor semester (${label}): ${huma.length}, at most ${BACHELOR_MAX_HUMA} (${shortList(huma)})`);
  }
  if (core.length > BACHELOR_MAX_CORE) {
    errors.push(`Too many core courses in the bachelor semester (${label}): ${core.length}, at most ${BACHELOR_MAX_CORE} (${shortList(core)})`);
  }
  return errors;
}

// Req 60 and the plan kept in sync: once BACH 800 is in the student's draft schedule of a plan term
// (added from the Overview), the plan must place it in that same term. A scheduled term that is
// not one of the plan's terms (e.g. the running term) has nothing to match.
//   scheduledTerm: { academicYear, season } of the draft holding BACH 800, or null
export function scheduledBachelorProblems({ scheduledTerm, bachelorTerm, places }) {
  if (!scheduledTerm || !places.some((p) => sameTerm(p, scheduledTerm))) return [];
  if (sameTerm(bachelorTerm, scheduledTerm)) return [];
  const label = seasonLabel(scheduledTerm);
  return bachelorTerm
    ? [`${BACHELOR_PROJECT_CODE} is in the student's ${label} schedule, so the bachelor semester must be ${label}, not ${seasonLabel(bachelorTerm)}`]
    : [`${BACHELOR_PROJECT_CODE} is in the student's ${label} schedule; place it in ${label} in the graduation plan`];
}

// Req 59's eligibility (passed to it as `eligibility`), as short messages for submitting the plan,
// one per thing to do: courses to move earlier, courses still to place, too many failed courses
//   assignments: the plan's placements, to tell a course placed too late from one not placed yet
export function bachelorEligibilityProblems(eligibility, bachelorTerm, assignments = []) {
  if (!eligibility || eligibility.eligible) return [];
  const label = seasonLabel(bachelorTerm);
  const placedAt = new Map(assignments.map((a) => [a.courseCode, a]));
  const missing = [...eligibility.missingEnglish, ...eligibility.incompleteCourses].map((c) => c.courseCode);
  const tooLate = missing.filter((code) => placedAt.has(code));
  const unplaced = missing.filter((code) => !placedAt.has(code));
  const problems = [];
  if (tooLate.length) problems.push(`Move ${shortList(tooLate)} to a term before the bachelor semester (${label})`);
  if (unplaced.length) problems.push(`Place ${shortList(unplaced)} in a term before the bachelor semester (${label})`);
  if (eligibility.failedCourses.length > 2) {
    const failed = eligibility.failedCourses.map((c) => c.courseCode);
    problems.push(`The bachelor project allows at most 2 failed semester 1-6 courses; the student has ${failed.length} (${shortList(failed)})`);
  }
  return problems;
}

// Checks every placed course (reqs 103-104). Completeness is NOT checked here: an unfinished plan
// is a valid draft, and submission (107) checks that every remaining course is placed.
//   assignments:      [{ courseCode, academicYear, season }] from the Advisor
//   places:           planPlaces(), in date order
//   remainingCourses: [{ code, creditHours, courseType, offeringSeasons, prerequisites: [{ code }] }]
//   passedCodes / currentCodes: courses passed, and registered in the running term (count as passed)
//   hourLimits:       [{ name, places, maxHours }], one per planHourTerms() term
// Returns a list of error messages; empty means the placements are valid.
//   bachelorTerm:     { academicYear, season } of the bachelor semester (bachelorTermOf), or null
export function checkPlacements({ assignments, places, remainingCourses, passedCodes, currentCodes, hourLimits, bachelorTerm = null }) {
  const errors = [];
  const remaining = new Map(remainingCourses.map((course) => [course.code, course]));
  const placeIndex = new Map(places.map((place, i) => [seasonLabel(place), i]));
  const done = new Set([...passedCodes, ...currentCodes]);
  const placedAt = new Map(); // courseCode -> index in places

  for (const assignment of assignments) {
    const { courseCode } = assignment;
    const label = seasonLabel(assignment);
    if (placedAt.has(courseCode)) {
      errors.push(`${courseCode} is assigned more than once`);
    } else if (!remaining.has(courseCode)) {
      errors.push(`${courseCode} is not a remaining course for this student`);
    } else if (!placeIndex.has(label)) {
      errors.push(`${courseCode} is assigned to ${label}, which is not one of the plan's terms`);
    } else {
      placedAt.set(courseCode, placeIndex.get(label));
    }
  }

  for (const [code, index] of placedAt) {
    const course = remaining.get(code);
    const where = seasonLabel(places[index]);
    if (!isOfferedIn(course, places[index].season)) {
      const offered = course.offeringSeasons.join(', ') || 'no season';
      errors.push(`${code} isn't offered in ${where} (only in ${offered})`);
    }
    for (const { code: prerequisite } of course.prerequisites) {
      if (done.has(prerequisite)) continue;
      const prerequisiteIndex = placedAt.get(prerequisite);
      if (prerequisiteIndex === undefined) {
        errors.push(`${code} needs ${prerequisite} first: place ${prerequisite} in an earlier term`);
      } else if (prerequisiteIndex >= index) {
        errors.push(`${code} (${where}) needs ${prerequisite} in an earlier term`);
      }
    }
  }

  errors.push(...checkBachelorTerm({ bachelorTerm, assignments, places, remainingCourses }));

  for (const limit of hourLimits) {
    // The bachelor semester has no credit-hour limit: only its course counts above
    if (bachelorTerm && limit.places.includes(seasonLabel(bachelorTerm))) continue;
    const hours = sumHours(
      [...placedAt]
        .filter(([, index]) => limit.places.includes(seasonLabel(places[index])))
        .map(([code]) => remaining.get(code))
    );
    if (hours > limit.maxHours) errors.push(`${limit.name} is over its limit: ${hours} of ${limit.maxHours} credit hours`);
  }

  return errors;
}

// The latest semester the plan has a course in (null for an empty plan): when the student graduates
export function lastPlannedSemester({ assignments, places }) {
  const semesterOf = new Map(places.map((place) => [seasonLabel(place), place.semester]));
  const semesters = assignments.map((a) => semesterOf.get(seasonLabel(a))).filter((s) => s != null);
  return semesters.length ? Math.max(...semesters) : null;
}

// Graduating on time: no course is placed after GRADUATION_SEMESTER. Calculated, never stored.
//   assignments: [{ academicYear, season }]; places: planPlaces()
export function graduatesOnTime({ assignments, places }) {
  const semesterOf = new Map(places.map((place) => [seasonLabel(place), place.semester]));
  return assignments.every((a) => (semesterOf.get(seasonLabel(a)) ?? 0) <= GRADUATION_SEMESTER);
}

// Req 107: whether a plan is complete enough to submit (placements are checked separately).
// Every remaining core / huma course must be assigned, and the student must reach
// REQUIRED_ELECTIVES. The one exception: the only unassigned course is a failed one (F, FF or FA)
// covered by an approved exit exam.
//   approvedExitExamCodes: failed courses with an approved exit-exam request (Team 2)
// Returns the reasons the plan cannot be submitted; empty means it can.
//   bachelorTerm / bachelorEligibility: the bachelor semester (where BACH 800 is placed) and req 59's
//   eligibility by it; an unplaced bachelor project is reported like any unassigned course
export function checkComplete({
  assignments,
  remainingCourses,
  failedCodes,
  passedElectives,
  approvedExitExamCodes,
  bachelorTerm = null,
  bachelorEligibility = null,
}) {
  const errors = [];
  errors.push(...bachelorEligibilityProblems(bachelorEligibility, bachelorTerm, assignments));
  const placed = new Set(assignments.map((a) => a.courseCode));
  const unassigned = remainingCourses.filter((c) => c.courseType !== 'elective' && !placed.has(c.code));

  const coveredByExitExam =
    unassigned.length === 1 &&
    failedCodes.includes(unassigned[0].code) &&
    approvedExitExamCodes.includes(unassigned[0].code);
  if (unassigned.length && !coveredByExitExam) {
    const codes = unassigned.map((c) => c.code);
    errors.push(`${codes.length} course${codes.length === 1 ? '' : 's'} still to place: ${shortList(codes)}`);
  }

  const placedElectives = remainingCourses.filter((c) => c.courseType === 'elective' && placed.has(c.code)).length;
  if (passedElectives + placedElectives < REQUIRED_ELECTIVES) {
    const more = REQUIRED_ELECTIVES - passedElectives - placedElectives;
    errors.push(
      `${more} more elective${more === 1 ? '' : 's'} needed: ${REQUIRED_ELECTIVES} are required ` +
        `(${passedElectives} passed, ${placedElectives} in the plan)`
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

// Only the student's currently assigned Advisor works on their plan (creates, edits, deletes,
// submits). If the student is reassigned, the plan follows to the new Advisor.
export const isAssignedAdvisor = (user, assignedAdvisorId) =>
  user.role === 'advisor' && assignedAdvisorId != null && String(assignedAdvisorId) === String(user.id);

// Reqs 106, 110: who may see a plan.
//   - A private draft: only the student's assigned Advisor (the one who may edit it). After a
//     reassignment the new Advisor carries it on and the old one no longer sees it.
//   - Once submitted: the Advisor who submitted it, and every Coordinator. The student's current
//     Advisor too, so a plan the Coordinator rejected can still be corrected after a reassignment.
//   - Once accepted: the student too (114).
//   viewer: { id, role }; plan: { student, status, createdBy, submittedBy }; assignedAdvisorId: the student's Advisor now
export function canViewPlan(viewer, plan, assignedAdvisorId) {
  const isViewer = (id) => id != null && String(id) === String(viewer.id);
  if (isDraft(plan)) return isAssignedAdvisor(viewer, assignedAdvisorId);
  if (viewer.role === 'coordinator') return true;
  if (viewer.role === 'advisor') return isViewer(plan.submittedBy) || isAssignedAdvisor(viewer, assignedAdvisorId);
  return viewer.role === 'student' && plan.status === 'Accepted' && String(plan.student) === String(viewer.id);
}

// Req 117: what the student is told when the Coordinator decides their plan (req 113)
export function planDecisionNotification(decision, responseNote) {
  const note = responseNote ? ` Coordinator's note: ${responseNote}` : '';
  if (decision === 'Accepted') {
    return {
      title: 'Your graduation plan was accepted',
      message: `The Coordinator accepted your graduation plan. You can now view it.${note}`,
    };
  }
  return {
    title: 'Your graduation plan was rejected',
    message: `The Coordinator rejected your graduation plan. Your advisor will correct it and submit it again.${note}`,
  };
}
