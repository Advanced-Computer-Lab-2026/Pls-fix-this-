// Rules: pure business functions with no database access
// Req 60 uses the bachelor-semester rules of the graduation plan (same requirement, one definition)
// and the term phases of the academic terms; both are pure rules files.
import {
  BACHELOR_PROJECT_CODE, BACHELOR_SEASONS, BACHELOR_MAX_CORE, BACHELOR_MAX_HUMA, isBachelorHuma, isBachelorProject,
} from '../graduation_plans/graduation_plans.rules.js';
import { getTermPhase } from '../academicTerms/academicTerms.rules.js';

export { BACHELOR_PROJECT_CODE, BACHELOR_SEASONS, BACHELOR_MAX_CORE, BACHELOR_MAX_HUMA, isBachelorProject };

const ABSENCE_GRADE = 'FA';
const PROBATION = 'probation';

// --- Req 69: the mandatory list after approved removals -----------------------
// Shared contract: what a student must take is the req 61 candidates minus every course the
// Coordinator approved for removal. Does not change the input.
export function getMandatoryCourses({ candidates, approvedRemovalCodes = [] }) {
  const removed = new Set(approvedRemovalCodes);
  return candidates.filter((course) => !removed.has(course.courseCode));
}

// --- Req 63: selecting the mandatory courses for the draft --------------------

// The mandatory courses the Advisor can put in the draft: those with a published offering in the
// term (the others are left out; their removal can be requested), plus any already in the draft.
//   mandatory: getMandatoryCourses(...); offeringsByCode: { 'CSEN 401': [{ offeringId, eligibleGroups }] }
//   draftCourses: the draft's courses ({ courseCode, mandatory })
export function buildMandatorySelection({ mandatory, offeringsByCode, draftCourses }) {
  const inDraft = new Set(draftCourses.map((c) => c.courseCode));
  return mandatory
    .map((course) => ({
      courseCode: course.courseCode,
      courseName: course.courseName,
      creditHours: course.creditHours,
      reason: course.reason,
      inDraft: inDraft.has(course.courseCode),
      offerings: offeringsByCode[course.courseCode] ?? [],
    }))
    .filter((course) => course.inDraft || course.offerings.length > 0);
}

// Why this selection can't be added, as { status, message }, or null with the courses to add.
// Checked in order: the draft is editable, no course twice, each is selectable and not already in
// the draft with one of its offerings chosen, and together they fit the hours left (the same
// calculation as the draft's hours, Team 4's req 73).
//   editable: the draft may still change; items: buildMandatorySelection(...)
//   selection: [{ courseCode, offeringId }]; hours: { limit, remaining } (limit null = no limit)
export function checkMandatorySelection({ editable, status, items, selection, hours }) {
  if (!editable) {
    return { status: 409, message: `The schedule is ${status}; mandatory courses can only be added while it is a Draft` };
  }
  const codes = selection.map((s) => s.courseCode);
  const repeated = codes.find((code, i) => codes.indexOf(code) !== i);
  if (repeated) return { status: 400, message: `${repeated} is selected twice` };

  for (const { courseCode, offeringId } of selection) {
    const item = items.find((i) => i.courseCode === courseCode);
    if (!item) return { status: 400, message: `${courseCode} is not a mandatory course offered in this term` };
    if (item.inDraft) return { status: 409, message: `${courseCode} is already in the draft` };
    if (!item.offerings.some((o) => String(o.offeringId) === String(offeringId))) {
      return { status: 400, message: `Choose one of the published offerings of ${courseCode} in this term` };
    }
  }

  const needed = selection.reduce((sum, s) => sum + items.find((i) => i.courseCode === s.courseCode).creditHours, 0);
  if (hours.limit != null && needed > hours.remaining) {
    return {
      status: 400,
      message: `The selected mandatory courses need ${needed} hours, but only ${Math.max(hours.remaining, 0)} of the ${hours.limit} allowed remain. Request approved extra hours, or the removal of a mandatory course, first`,
    };
  }
  return null;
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
        // The bachelor project is not a mandatory course to catch up on: req 60 places it
        !isBachelorProject(course.code) &&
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
// Added by Team 2 because nothing provided it yet. Team 5: please review.

// True when the student is in the last year of their programme: their current semester is the
// final recommended semester of their major's curriculum, or the one before it (or later).
// curriculum: [{ recommendedSemester }] as returned by academic-records' findCurriculum
export function isGraduatingWithinYear(currentSemester, curriculum) {
  const semesters = curriculum.map((course) => course.recommendedSemester).filter(Number.isInteger);
  if (!semesters.length) return false;
  return currentSemester >= Math.max(...semesters) - 1;
}

// --- Req 60: the bachelor project in a student's schedule ----------------------------------------
// An eligible student (req 59) takes the bachelor project (BACH 800) in a Winter or Spring term:
// that term is their bachelor semester. With the project they may take up to four courses, at most
// 2 core and 2 humanities (German, Seminar, Introduction to Management, Project Management). Those
// courses are extra hours: the term's allowance covers the project only, and the rest goes through
// the extra-hours approval and payment flow (Team 2), which adds the activated hours to the limit.

// The term's allowance: the project's hours in the bachelor semester, the usual allowance otherwise.
//   allowedHours: calcAllowance(...) (null when the semester has none)
//   draftCourses: the term's draft courses ({ courseCode, creditHours })
export function termAllowance({ allowedHours, draftCourses = [] }) {
  const project = draftCourses.find((course) => isBachelorProject(course.courseCode));
  return project ? project.creditHours : allowedHours;
}

// The courses taken with the project, by kind. courses: [{ courseCode, courseType }]; the project
// itself is left out.
export function splitBachelorCourses(courses) {
  const others = courses.filter((course) => !isBachelorProject(course.courseCode));
  const huma = others.filter((course) => isBachelorHuma(course.courseCode));
  const core = others.filter((course) => !isBachelorHuma(course.courseCode) && course.courseType === 'core');
  const notAllowed = others.filter((course) => !isBachelorHuma(course.courseCode) && course.courseType !== 'core');
  return { core, huma, notAllowed };
}

// What breaks the bachelor semester's course rules, as messages ([] when nothing does)
export function bachelorCourseProblems(courses) {
  const { core, huma, notAllowed } = splitBachelorCourses(courses);
  const codes = (list) => list.map((course) => course.courseCode).join(', ');
  const problems = [];
  if (notAllowed.length) {
    problems.push(`Only core courses and humanities (German, Seminar, Introduction to Management, Project Management) can be taken with the bachelor project, not ${codes(notAllowed)}`);
  }
  if (core.length > BACHELOR_MAX_CORE) {
    problems.push(`At most ${BACHELOR_MAX_CORE} core courses can be taken with the bachelor project, not ${core.length} (${codes(core)})`);
  }
  if (huma.length > BACHELOR_MAX_HUMA) {
    problems.push(`At most ${BACHELOR_MAX_HUMA} humanities can be taken with the bachelor project, not ${huma.length} (${codes(huma)})`);
  }
  return problems;
}

// The same limit counted over the whole bachelor semester, not one request at a time: the courses
// already taken with the project (in the draft, or in pending or approved extra-hours requests) plus
// the ones being added. A course in both lists counts once. [] when everything fits.
//   taken, adding: [{ courseCode, courseType }] (the project itself is ignored)
export function bachelorLimitProblems({ taken = [], adding = [] }) {
  const takenCodes = new Set(taken.map((course) => course.courseCode));
  const fresh = adding.filter((course, i) => !takenCodes.has(course.courseCode) && adding.findIndex((c) => c.courseCode === course.courseCode) === i);
  if (!fresh.length) return [];
  const before = splitBachelorCourses(taken.filter((course, i) => taken.findIndex((c) => c.courseCode === course.courseCode) === i));
  const now = splitBachelorCourses(fresh);
  const codes = (list) => list.map((course) => course.courseCode).join(', ');
  const problems = [];
  if (now.notAllowed.length) {
    problems.push(`Only core courses and humanities (German, Seminar, Introduction to Management, Project Management) can be taken with the bachelor project, not ${codes(now.notAllowed)}`);
  }
  const over = (kind, label, max) => {
    if (before[kind].length + now[kind].length <= max) return;
    problems.push(
      before[kind].length
        ? `At most ${max} ${label} can be taken with the bachelor project: ${codes(before[kind])} ${before[kind].length === 1 ? 'is' : 'are'} already taken, so ${codes(now[kind])} can't be added`
        : `At most ${max} ${label} can be taken with the bachelor project, not ${now[kind].length} (${codes(now[kind])})`
    );
  };
  over('core', 'core courses', BACHELOR_MAX_CORE);
  over('huma', 'humanities', BACHELOR_MAX_HUMA);
  return problems;
}

// The term a season choice means: the earliest term of that season that has not ended, or null.
//   terms: [{ _id, season, academicYear, startDate, endDate, ... }]
export function pickBachelorTerm(terms, season, now = new Date()) {
  return (
    terms
      .filter((term) => term.season === season && getTermPhase(term, now) !== 'ended')
      .sort((a, b) => new Date(a.startDate) - new Date(b.startDate))[0] ?? null
  );
}

// Why the project can't be added to the chosen term's draft, or null when it can.
// Returns { status, message } (the service throws it).
//   season: 'Winter' | 'Spring'; eligibility: isBachelorEligible(...); passedProject: boolean
//   bachelorTermName: the term whose draft already holds the project, or null
//   term: pickBachelorTerm(...); offered: the project has a published offering in it
//   draft: { status, editable, courses: [{ courseCode, courseType }] } or null when there is none
export function addBachelorProjectBlocker({ season, eligibility, passedProject, bachelorTermName, term, offered, draft }) {
  if (!BACHELOR_SEASONS.includes(season)) {
    return { status: 400, message: `The bachelor project is taken in Winter or Spring, not ${season}` };
  }
  if (passedProject) return { status: 409, message: `The student has already passed ${BACHELOR_PROJECT_CODE}` };
  if (!eligibility.eligible) {
    return { status: 400, message: 'The student is not eligible for the bachelor project yet (see the bachelor-project eligibility)' };
  }
  if (bachelorTermName) {
    return { status: 409, message: `The bachelor project is already in the ${bachelorTermName} schedule; remove it there first` };
  }
  if (!term) return { status: 404, message: `There is no upcoming ${season} term` };
  if (!offered) return { status: 404, message: `${BACHELOR_PROJECT_CODE} has no published offering in ${term.name}` };
  if (!draft) return null; // no schedule yet: the service creates the draft first (req 62)
  if (!draft.editable) {
    return { status: 409, message: `The ${term.name} schedule is ${draft.status}; the project can only be added while it is a draft` };
  }
  const problems = bachelorCourseProblems(draft.courses);
  if (problems.length) {
    return { status: 400, message: `${problems.join('; ')}. Remove the other courses from the ${term.name} draft first` };
  }
  return null;
}
