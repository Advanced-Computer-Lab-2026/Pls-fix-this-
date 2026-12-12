// Rules: the Living plan (plan recovery), pure functions, no database access.
//
// An accepted graduation plan is never changed. These rules compare it with what really happened
// (failed courses, courses not taken, later courses they block) and work out the recovery paths:
// for every affected course, where it can be taken instead (next semester, a Summer round, with the
// bachelor, or an extra semester), what each choice does to the rest of the plan, and which one is
// best. Nothing here is stored except the student's choices: the projection is always recalculated.
import {
  BACHELOR_MAX_CORE,
  BACHELOR_MAX_HUMA,
  BACHELOR_SEASONS,
  GRADUATION_SEMESTER,
  PLAN_SEASONS,
  isBachelorHuma,
  isBachelorProject,
  seasonLabel,
  shortList,
  termOf,
} from '../graduation_plans/graduation_plans.rules.js';
import { BACHELOR_MAX_FAILED, canIncreaseAllowance, isBachelorEligible } from '../advising/advising.rules.js';
// Req 83's extra-hours prices (EGP per credit hour): a course taken again, a course never taken
import { PRICE_NEW, PRICE_REPEATED } from '../extra-hours/extra-hours.rules.js';

// Why a course is off-plan:
//   failed:   planned in a term that has ended, and its latest grade is a fail (F, FF or FA)
//   notTaken: planned in a term that has ended (or is running, when the student has a schedule
//             for it) and never taken: dropped, or a different schedule
//   blocked:  planned in the running term, but it needs a course that was failed or not taken
export const ISSUE_REASONS = ['failed', 'notTaken', 'blocked'];

// Where an affected course can go instead, in the order they are shown
export const OPTION_KINDS = ['nextSemester', 'summer', 'withBachelor', 'extraSemester'];

// How many terms may be added after the plan's last term to fit the moved courses
export const MAX_EXTENSION_SLOTS = 16;

const isSummer = (season) => termOf(season) === 'Summer';
const sameTerm = (a, b) => Boolean(a && b) && a.academicYear === b.academicYear && a.season === b.season;

// A number that sorts terms by date: Winter < Spring < Summer Round 1 < Summer Round 2 < next Winter
export const termKey = ({ academicYear, season }) =>
  Number(academicYear.slice(0, 4)) * PLAN_SEASONS.length + PLAN_SEASONS.indexOf(season);

// The place right after one (Summer Round 2 -> next year's Winter)
export function nextPlace({ academicYear, season }) {
  const index = PLAN_SEASONS.indexOf(season) + 1;
  if (index < PLAN_SEASONS.length) return { academicYear, season: PLAN_SEASONS[index] };
  const [first, second] = academicYear.split('/').map(Number);
  return { academicYear: `${first + 1}/${second + 1}`, season: PLAN_SEASONS[0] };
}

// The semester the student was in during a term that has already started: every Winter and Spring
// between it and the running term is one semester (a Summer keeps its Spring's semester)
export function semesterOfStartedTerm(term, current, currentSemester) {
  let semester = currentSemester;
  let place = term;
  const end = termKey(current);
  while (termKey(place) < end) {
    place = nextPlace(place);
    if (!isSummer(place.season)) semester -= 1;
  }
  return semester;
}

// --- Slots: the terms a course can be in --------------------------------------

// The open terms of the projection, in date order: the running term (if the plan has it) and every
// term still ahead. Each has its semester and its credit-hour limit (both Summer rounds share one).
//   places:      graduation_plans' planPlaces() from today, each with its semester
//   hourLimits:  [{ name, places: ['Summer Round 1 2026/2027', ...], maxHours }]
function buildSlots({ planTerms, current, places, hourLimits, currentSemester }) {
  const currentKey = termKey(current);
  const byKey = new Map();
  for (const place of places) byKey.set(termKey(place), { ...place });
  // A plan term ahead that today's places do not have (e.g. Summer Round 2 while Round 1 runs)
  for (const term of planTerms) {
    const key = termKey(term);
    if (key > currentKey && !byKey.has(key)) byKey.set(key, { academicYear: term.academicYear, season: term.season });
  }
  const ahead = [...byKey.entries()].sort(([a], [b]) => a - b).map(([, place]) => place);

  const slots = [];
  if (planTerms.some((term) => termKey(term) === currentKey)) {
    slots.push({ ...current, semester: currentSemester, phase: 'running' });
  }
  let lastSemester = currentSemester;
  for (const place of ahead) {
    const semester = place.semester ?? lastSemester;
    lastSemester = semester;
    slots.push({ academicYear: place.academicYear, season: place.season, semester, phase: 'ahead' });
  }
  return slots.map((slot) => {
    const name = seasonLabel(slot);
    const limit = hourLimits.find((l) => l.places.includes(name));
    return {
      ...slot,
      name,
      key: termKey(slot),
      limitName: `${termOf(slot.season)} ${slot.academicYear}`,
      maxHours: limit ? limit.maxHours : null,
      extension: false,
    };
  });
}

// One more term after the last slot, with the standard allowance of its semester
function addExtensionSlot(slots, allowanceBySemester) {
  const last = slots[slots.length - 1];
  const place = nextPlace(last);
  const semester = isSummer(place.season) ? last.semester : last.semester + 1;
  slots.push({
    ...place,
    semester,
    phase: 'ahead',
    name: seasonLabel(place),
    key: termKey(place),
    limitName: `${termOf(place.season)} ${place.academicYear}`,
    maxHours: allowanceBySemester[semester] ?? null,
    extension: true,
  });
}

// --- What went off-plan -------------------------------------------------------

// Each course of the accepted plan with what happened to it, and the courses that need a new place.
//   planTerms:      the accepted plan's terms [{ academicYear, season, courses: [{ courseCode, ... }] }]
//   current:        the running (or last started) term { academicYear, season }
//   courses:        Map courseCode -> catalogue course { code, name, creditHours, courseType, prerequisites }
//   passedCodes / currentCodes: passed, and in the student's schedule of the running term
//   failedAttempts: latest failing attempts [{ courseCode, grade }]
// outcome per planned course: passed | inProgress | failed | notTaken | blocked | planned | doneEarly
//   assumeFailed:   "what if": running-term courses to treat as failed (nothing is stored)
export function findIssues({ planTerms, current, courses, passedCodes, currentCodes, failedAttempts, assumeFailed = [] }) {
  const currentKey = termKey(current);
  const passed = new Set(passedCodes);
  const inProgress = new Set(currentCodes);
  const failed = new Map(failedAttempts.map((a) => [a.courseCode, a.grade]));
  const assumed = new Set(assumeFailed);
  // With no schedule for the running term yet (registration data not in), its planned courses are
  // taken to be in progress rather than reported as not taken
  const hasSchedule = currentCodes.length > 0;

  const outcomes = new Map(); // courseCode -> outcome
  const issues = [];
  const addIssue = (courseCode, reason, plannedTerm, extra = {}) => {
    issues.push({ courseCode, reason, plannedTerm, ...extra });
  };

  for (const term of planTerms) {
    const key = termKey(term);
    for (const { courseCode } of term.courses) {
      if (passed.has(courseCode)) outcomes.set(courseCode, key > currentKey ? 'doneEarly' : 'passed');
      else if (key === currentKey && assumed.has(courseCode)) {
        outcomes.set(courseCode, 'failed');
        addIssue(courseCode, 'failed', term, { grade: failed.get(courseCode) ?? null, whatIf: true });
      } else if (inProgress.has(courseCode)) outcomes.set(courseCode, key > currentKey ? 'doneEarly' : 'inProgress');
      else if (key > currentKey) outcomes.set(courseCode, 'planned');
      else if (key < currentKey) {
        const reason = failed.has(courseCode) ? 'failed' : 'notTaken';
        outcomes.set(courseCode, reason);
        addIssue(courseCode, reason, term, failed.has(courseCode) ? { grade: failed.get(courseCode) } : {});
      } else if (hasSchedule) {
        outcomes.set(courseCode, 'notTaken');
        addIssue(courseCode, 'notTaken', term);
      } else {
        outcomes.set(courseCode, 'planned');
      }
    }
  }

  // Running-term courses that need a course which is now off-plan cannot be taken as planned
  const offPlan = new Set(issues.map((i) => i.courseCode));
  const runningTerm = planTerms.find((term) => termKey(term) === currentKey);
  for (const { courseCode } of runningTerm?.courses ?? []) {
    if (outcomes.get(courseCode) !== 'planned') continue;
    const missing = (courses.get(courseCode)?.prerequisites ?? []).map((p) => p.code).find((code) => offPlan.has(code));
    if (missing) {
      outcomes.set(courseCode, 'blocked');
      addIssue(courseCode, 'blocked', runningTerm, { because: missing });
    }
  }

  // A core or humanities course failed outside the plan's terms (e.g. in the term that was running
  // when the plan was made) and not placed in a term ahead also needs a place
  const placedAhead = new Set(
    planTerms.filter((t) => termKey(t) > currentKey).flatMap((t) => t.courses.map((c) => c.courseCode))
  );
  for (const { courseCode, grade } of failedAttempts) {
    const course = courses.get(courseCode);
    if (!course || course.courseType === 'elective') continue;
    if (passed.has(courseCode) || inProgress.has(courseCode) || outcomes.has(courseCode) || placedAhead.has(courseCode)) continue;
    addIssue(courseCode, 'failed', null, { grade });
  }

  return { issues, outcomes };
}

// Affected courses in the order they are decided: a course before any affected course that needs
// it, otherwise by the term they were planned in, then by code
export function orderIssues(issues, courses) {
  const codes = new Set(issues.map((i) => i.courseCode));
  const needs = (code) => (courses.get(code)?.prerequisites ?? []).map((p) => p.code).filter((p) => codes.has(p));
  const sorted = [...issues].sort(
    (a, b) =>
      (a.plannedTerm ? termKey(a.plannedTerm) : -1) - (b.plannedTerm ? termKey(b.plannedTerm) : -1) ||
      a.courseCode.localeCompare(b.courseCode)
  );
  const done = new Set();
  const ordered = [];
  const visit = (issue, path = new Set()) => {
    if (done.has(issue.courseCode) || path.has(issue.courseCode)) return;
    path.add(issue.courseCode);
    for (const code of needs(issue.courseCode)) visit(sorted.find((i) => i.courseCode === code), path);
    done.add(issue.courseCode);
    ordered.push(issue);
  };
  for (const issue of sorted) visit(issue);
  return ordered;
}

// --- The projection -------------------------------------------------------------

// Places courses in slots and keeps every check: offered in that season, prerequisites in an
// earlier term, the term's credit-hour limit, and the bachelor semester's own rules
class Projection {
  constructor({ slots, courses, done, allowanceBySemester }) {
    this.slots = slots.map((slot) => ({ ...slot }));
    this.courses = courses;
    this.done = done; // Set of passed / in-progress codes
    this.allowanceBySemester = allowanceBySemester;
    this.placed = new Map(); // courseCode -> slot index
    this.swaps = new Map(); // elective taken instead -> the planned elective it replaces
    this.firstAhead = this.slots.findIndex((slot) => slot.phase === 'ahead');
    if (this.firstAhead === -1) this.firstAhead = this.slots.length;
  }

  clone() {
    const copy = Object.create(Projection.prototype);
    Object.assign(copy, this, { slots: this.slots.map((s) => ({ ...s })), placed: new Map(this.placed), swaps: new Map(this.swaps) });
    return copy;
  }

  indexOf(term) {
    return this.slots.findIndex((slot) => sameTerm(slot, term));
  }

  // Adds terms after the last one until `index` exists; false when that would add too many
  ensureSlot(index) {
    while (index >= this.slots.length) {
      if (this.slots.filter((s) => s.extension).length >= MAX_EXTENSION_SLOTS) return false;
      if (!this.slots.length) return false;
      addExtensionSlot(this.slots, this.allowanceBySemester);
    }
    return true;
  }

  get bachelorIndex() {
    for (const [code, index] of this.placed) if (isBachelorProject(code)) return index;
    return -1;
  }

  hoursIn(limitName, except) {
    let hours = 0;
    for (const [code, index] of this.placed) {
      if (code === except || this.slots[index].limitName !== limitName) continue;
      hours += this.courses.get(code)?.creditHours ?? 0;
    }
    return hours;
  }

  // The earliest slot a course can be in once its prerequisites are done or placed (Infinity when a
  // prerequisite is neither)
  earliestIndex(code) {
    let earliest = 0;
    for (const { code: prerequisite } of this.courses.get(code)?.prerequisites ?? []) {
      if (this.done.has(prerequisite)) continue;
      if (!this.placed.has(prerequisite)) return Infinity;
      earliest = Math.max(earliest, this.placed.get(prerequisite) + 1);
    }
    return earliest;
  }

  // The prerequisite that decides earliestIndex (for "pushed because it needs ...")
  latestPrerequisite(code) {
    let latest = null;
    for (const { code: prerequisite } of this.courses.get(code)?.prerequisites ?? []) {
      if (this.done.has(prerequisite) || !this.placed.has(prerequisite)) continue;
      if (!latest || this.placed.get(prerequisite) > this.placed.get(latest)) latest = prerequisite;
    }
    return latest;
  }

  isOffered(code, index) {
    const course = this.courses.get(code);
    const slot = this.slots[index];
    if (!course || !slot) return false;
    if (isBachelorProject(code)) return BACHELOR_SEASONS.includes(slot.season);
    return course.offeringSeasons.includes(termOf(slot.season));
  }

  // The courses in a slot that cannot stay once it is the bachelor semester: anything but core and
  // humanities, and those over the limits (kept in code order)
  overBachelorLimits(index) {
    const codes = [...this.placed].filter(([c, i]) => i === index && !isBachelorProject(c)).map(([c]) => c).sort();
    const keep = new Set([
      ...codes.filter(isBachelorHuma).slice(0, BACHELOR_MAX_HUMA),
      ...codes.filter((c) => !isBachelorHuma(c) && this.courses.get(c)?.courseType === 'core').slice(0, BACHELOR_MAX_CORE),
    ]);
    return codes.filter((c) => !keep.has(c));
  }

  // Whether a course can go in a slot (offered there, and room for it). ignoreHours: only the season.
  // The bachelor project itself has no hour limit: its term becomes the bachelor semester.
  fits(code, index, { ignoreHours = false } = {}) {
    if (!this.isOffered(code, index)) return false;
    if (ignoreHours || isBachelorProject(code)) return true;
    const course = this.courses.get(code);
    const slot = this.slots[index];
    const bachelorIndex = this.bachelorIndex;
    if (index === bachelorIndex && !isBachelorProject(code)) {
      // The bachelor semester: no hour limit, but only core courses (at most 2) and humanities (at most 2)
      const others = [...this.placed]
        .filter(([c, i]) => i === index && c !== code && !isBachelorProject(c))
        .map(([c]) => c);
      if (isBachelorHuma(code)) return others.filter(isBachelorHuma).length < BACHELOR_MAX_HUMA;
      if (course.courseType !== 'core') return false;
      return others.filter((c) => !isBachelorHuma(c) && this.courses.get(c)?.courseType === 'core').length < BACHELOR_MAX_CORE;
    }
    if (slot.maxHours == null) return true;
    // Both Summer rounds share one limit; the bachelor semester's limit does not apply
    if (bachelorIndex !== -1 && this.slots[bachelorIndex].limitName === slot.limitName) return true;
    return this.hoursIn(slot.limitName, code) + course.creditHours <= slot.maxHours;
  }

  // The first slot from `from` the course fits in, adding terms at the end if needed. When nothing
  // has room, the first slot it is offered in (reported as over the limit). -1 if never offered.
  findSlot(code, from, { strict = false } = {}) {
    for (const ignoreHours of strict ? [false] : [false, true]) {
      for (let index = Math.max(from, this.firstAhead); this.ensureSlot(index); index++) {
        if (this.fits(code, index, { ignoreHours })) return index;
      }
    }
    return -1;
  }

  // Moves every course that now comes too early for its prerequisites to the first term it fits
  // after them, until nothing moves. Returns { courseCode: prerequisite } for each course moved.
  cascade() {
    const pushedBy = new Map();
    for (let guard = 0; guard < 500; guard++) {
      const order = [...this.placed].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
      const late = order.find(([code, index]) => {
        const earliest = this.earliestIndex(code);
        return earliest !== Infinity && index < earliest;
      });
      if (!late) break;
      const [code] = late;
      const because = this.latestPrerequisite(code);
      const target = this.findSlot(code, this.earliestIndex(code));
      if (target === -1) {
        this.placed.delete(code);
      } else {
        this.placed.set(code, target);
      }
      pushedBy.set(code, because);
    }
    return pushedBy;
  }

  lastSemester() {
    const semesters = [...this.placed.values()].map((index) => this.slots[index].semester);
    return semesters.length ? Math.max(...semesters) : null;
  }
}

// Req 59's bachelor eligibility at the projection's bachelor semester: what is passed, taken now or
// placed before it counts as done. null when the bachelor project has no place (or is done).
function bachelorEligibilityOf(projection, { curriculum, passedCodes, currentCodes, failedAttempts }) {
  const bachelorIndex = projection.bachelorIndex;
  if (bachelorIndex === -1) return null;
  const doneBefore = new Set([...passedCodes, ...currentCodes]);
  for (const [code, index] of projection.placed) if (index < bachelorIndex) doneBefore.add(code);
  return isBachelorEligible({
    curriculum,
    passedCodes: [...doneBefore],
    failed: failedAttempts.filter((a) => !doneBefore.has(a.courseCode)),
  });
}

// Moves courses until the projection holds together: courses after their prerequisites (cascade),
// and the bachelor project after every course it needs (postponed to a later Winter or Spring when
// a moved semester 1-6 course now comes too late). Returns { courseCode: the course that moved it }.
// The major's electives the student could take instead of one planned elective: not passed, not
// taken now, and not already in the projection
function electiveAlternatives(projection, input, code) {
  return input.curriculum
    .filter((c) => c.courseType === 'elective' && c.code !== code)
    .map((c) => c.code)
    .filter((c) => !projection.done.has(c) && !projection.placed.has(c))
    .sort();
}

function settle(projection, input) {
  const pushedBy = projection.cascade();
  for (let guard = 0; guard < 5; guard++) {
    const eligibility = bachelorEligibilityOf(projection, input);
    if (!eligibility || eligibility.eligible) break;
    const missing = [...eligibility.missingEnglish, ...eligibility.incompleteCourses].map((c) => c.courseCode);
    // More than BACHELOR_MAX_FAILED failed semester 1-6 courses: the earliest retakes must be passed
    // first, until only the allowed number is still failed at the bachelor semester
    const extraFailed = eligibility.failedCourses.length - BACHELOR_MAX_FAILED;
    if (extraFailed > 0) {
      const retakes = eligibility.failedCourses
        .map((c) => c.courseCode)
        .filter((code) => projection.placed.has(code))
        .sort((a, b) => projection.placed.get(a) - projection.placed.get(b));
      if (retakes.length < extraFailed) break;
      missing.push(...retakes.slice(0, extraFailed));
    }
    // Only courses that have a place can be waited for
    if (!missing.length || missing.some((code) => !projection.placed.has(code))) break;
    const last = missing.reduce((a, b) => (projection.placed.get(b) > projection.placed.get(a) ? b : a));
    const bachelorCode = [...projection.placed.keys()].find(isBachelorProject);
    projection.placed.delete(bachelorCode);
    const target = projection.findSlot(bachelorCode, projection.placed.get(last) + 1);
    if (target === -1) break;
    projection.placed.set(bachelorCode, target);
    pushedBy.set(bachelorCode, last);
    // The new bachelor semester keeps at most 2 core courses and 2 humanities; the rest move on
    for (const code of projection.overBachelorLimits(target)) {
      projection.placed.delete(code);
      const from = Math.max(target + 1, projection.earliestIndex(code));
      let best = { code, slot: from === Infinity ? -1 : projection.findSlot(code, from) };
      // Electives are interchangeable (only how many counts): another elective that fits earlier
      // keeps the student closer to on time
      if (projection.courses.get(code)?.courseType === 'elective') {
        for (const alternative of electiveAlternatives(projection, input, code)) {
          const earliest = projection.earliestIndex(alternative);
          if (earliest === Infinity) continue;
          const slot = projection.findSlot(alternative, earliest, { strict: true });
          if (slot !== -1 && (best.slot === -1 || slot < best.slot)) best = { code: alternative, slot };
        }
      }
      if (best.slot === -1) continue;
      projection.placed.set(best.code, best.slot);
      if (best.code !== code) {
        projection.swaps.set(best.code, projection.swaps.get(code) ?? code);
        projection.swaps.delete(code);
      } else {
        pushedBy.set(code, bachelorCode);
      }
    }
    for (const [code, because] of projection.cascade()) pushedBy.set(code, because);
  }
  return pushedBy;
}

// What is still wrong with a projection, as messages: terms over their credit-hour limit and
// prerequisites that never get a place. Plus req 59's bachelor eligibility at the bachelor semester.
function evaluate(projection, input) {
  const warnings = [];
  const bachelorIndex = projection.bachelorIndex;
  const bachelorLimit = bachelorIndex === -1 ? null : projection.slots[bachelorIndex].limitName;
  const limits = new Map();
  for (const slot of projection.slots) if (slot.maxHours != null && slot.phase === 'ahead') limits.set(slot.limitName, slot.maxHours);
  for (const [name, maxHours] of limits) {
    if (name === bachelorLimit) continue;
    const hours = projection.hoursIn(name);
    if (hours > maxHours) {
      warnings.push(
        `${name} would have ${hours} credit hours, ${hours - maxHours} more than its limit of ${maxHours}. Your Advisor would need to approve the extra hours.`
      );
    }
  }
  for (const code of projection.placed.keys()) {
    if (projection.earliestIndex(code) === Infinity) {
      const missing = (projection.courses.get(code)?.prerequisites ?? [])
        .map((p) => p.code)
        .filter((p) => !projection.done.has(p) && !projection.placed.has(p));
      warnings.push(`${code} needs ${missing.join(', ')}, which has no place in the plan`);
    }
  }

  let bachelor = null;
  const eligibility = bachelorEligibilityOf(projection, input);
  if (eligibility) {
    const slot = projection.slots[bachelorIndex];
    const companions = [...projection.placed].filter(([c, i]) => i === bachelorIndex && !isBachelorProject(c)).map(([c]) => c);
    const huma = companions.filter(isBachelorHuma);
    const core = companions.filter((c) => !isBachelorHuma(c) && projection.courses.get(c)?.courseType === 'core');
    const other = companions.filter((c) => !huma.includes(c) && !core.includes(c));
    if (huma.length > BACHELOR_MAX_HUMA || core.length > BACHELOR_MAX_CORE || other.length) {
      warnings.push(`The bachelor semester (${slot.name}) allows at most ${BACHELOR_MAX_CORE} core courses and ${BACHELOR_MAX_HUMA} humanities: ${companions.join(', ')}`);
    }
    bachelor = {
      term: { academicYear: slot.academicYear, season: slot.season, name: slot.name },
      eligible: eligibility.eligible,
      missingCourses: [...eligibility.missingEnglish, ...eligibility.incompleteCourses].map((c) => c.courseCode),
      failedCourses: eligibility.failedCourses.map((c) => c.courseCode),
    };
    if (!eligibility.eligible) {
      const reasons = [];
      if (bachelor.missingCourses.length) reasons.push(`${bachelor.missingCourses.join(', ')} must be done before it`);
      if (bachelor.failedCourses.length > 2) reasons.push(`at most 2 failed semester 1-6 courses are allowed (${bachelor.failedCourses.join(', ')})`);
      warnings.push(`Not eligible for the bachelor project in ${slot.name}: ${reasons.join('; ')}`);
    }
  }

  const lastSemester = projection.lastSemester();
  return {
    warnings,
    bachelor,
    lastSemester,
    graduatesOnTime: lastSemester == null || lastSemester <= GRADUATION_SEMESTER,
  };
}

// Best first: bachelor-eligible, graduating earliest, fewest other courses moved, fewest warnings,
// then the earliest term
// A course taken with the bachelor counts as extra hours (req 60): approved and paid (req 83)
const needsExtraHours = (option) => option.kind === 'withBachelor';

// Best first. A probation student cannot get extra hours (req 83), so for them an option that needs
// them comes last; otherwise, between options that are as good, the one that needs no extra hours wins.
const rankOptionsFor = (canGetExtra) => (a, b) =>
  (canGetExtra ? 0 : Number(needsExtraHours(a)) - Number(needsExtraHours(b))) ||
  Number(b.bachelorEligible) - Number(a.bachelorEligible) ||
  (a.graduationSemester ?? 0) - (b.graduationSemester ?? 0) ||
  a.pushedCourses.length + a.swappedElectives.length - (b.pushedCourses.length + b.swappedElectives.length) ||
  a.warnings.length - b.warnings.length ||
  Number(needsExtraHours(a)) - Number(needsExtraHours(b)) ||
  a.key - b.key;

function optionKind(projection, index, baseLength) {
  const slot = projection.slots[index];
  if (slot.extension || index >= baseLength) return 'extraSemester';
  if (index === projection.bachelorIndex) return 'withBachelor';
  return isSummer(slot.season) ? 'summer' : 'nextSemester';
}

// Why the recommended option is the best one, in one sentence for the student
function recommendationReason(best, options, neededBy = []) {
  const others = options.filter((o) => o !== best);
  const parts = [];
  const stay = neededBy.map((n) => n.courseCode).filter((code) => !best.pushedCourses.includes(code));
  if (best.graduatesOnTime) parts.push('you still graduate on time');
  else parts.push(`you graduate in semester ${best.graduationSemester}, the earliest possible`);
  const changes = (o) => o.pushedCourses.length + o.swappedElectives.length;
  if (others.some((o) => changes(o) > changes(best))) {
    parts.push(best.pushedCourses.length + best.swappedElectives.length ? 'it changes the fewest other courses' : 'no other course has to move');
  }
  if (stay.length && others.some((o) => stay.some((code) => o.pushedCourses.includes(code)))) {
    parts.push(`${shortList(stay)} ${stay.length === 1 ? 'needs' : 'need'} it and can stay where planned`);
  }
  if (others.some((o) => !o.bachelorEligible) && best.bachelorEligible) parts.push('your bachelor semester stays eligible');
  if (!needsExtraHours(best) && others.some(needsExtraHours)) parts.push('it needs no extra hours');
  return `Recommended: ${parts.join(', ')}.`;
}

// --- Putting it together ----------------------------------------------------------

// The whole recovery picture for an accepted plan.
//   input: {
//     planTerms, current, currentSemester, places, hourLimits, allowanceBySemester,
//     curriculum: [{ code, name, creditHours, courseType, offeringSeasons, prerequisites, recommendedSemester }],
//     passedCodes, currentCodes, failedAttempts: [{ courseCode, grade }]
//   }
//   choices: [{ courseCode, academicYear, season }] the student picked (saved or being previewed)
// Returns { onTrack, issues (each with its options and the selected one), original, projected,
// invalidChoices }. A choice that is not one of a course's options is listed in invalidChoices and
// the recommended option is used instead.
export function planRecovery(input, choices = []) {
  const courses = new Map(input.curriculum.map((c) => [c.code, c]));
  const done = new Set([...input.passedCodes, ...input.currentCodes]);
  const { issues, outcomes } = findIssues({ ...input, courses });
  const currentKey = termKey(input.current);

  const original = originalTimeline(input, courses, outcomes);
  const baseSlots = buildSlots(input);
  const base = new Projection({ slots: baseSlots, courses, done, allowanceBySemester: input.allowanceBySemester });

  // The accepted plan's courses that still have to be taken, where the plan put them
  const offPlan = new Set(issues.map((i) => i.courseCode));
  for (const term of input.planTerms) {
    if (termKey(term) < currentKey) continue;
    const index = base.indexOf(term);
    if (index === -1) continue;
    for (const { courseCode } of term.courses) {
      if (done.has(courseCode) || offPlan.has(courseCode) || !courses.has(courseCode)) continue;
      base.placed.set(courseCode, index);
    }
  }
  const originalAt = new Map(base.placed);

  // Planned courses still ahead that need an affected course (why moving it matters)
  const neededByOf = (code) =>
    input.planTerms
      .filter((term) => termKey(term) >= currentKey)
      .flatMap((term) =>
        term.courses
          .filter((c) => (courses.get(c.courseCode)?.prerequisites ?? []).some((p) => p.code === code))
          .map((c) => ({ courseCode: c.courseCode, term: seasonLabel(term) }))
      );

  const rankOptions = rankOptionsFor(canIncreaseAllowance(input.academicStanding));
  const choiceOf = new Map(choices.map((c) => [c.courseCode, c]));
  const invalidChoices = choices.filter((c) => !offPlan.has(c.courseCode)).map((c) => c.courseCode);

  // Each affected course in turn: list its options given the ones decided before it, then keep the
  // student's choice (or the recommended option)
  const decided = base.clone();
  const resolved = [];
  for (const issue of orderIssues(issues, courses)) {
    const course = courses.get(issue.courseCode);
    const options = course ? listOptions(decided, issue.courseCode, baseSlots.length, input) : [];
    const recommended = options.length ? [...options].sort(rankOptions)[0] : null;
    if (recommended) recommended.recommended = true;
    const choice = choiceOf.get(issue.courseCode);
    let selected = recommended;
    if (choice) {
      const picked = options.find((o) => sameTerm(o, choice));
      if (picked) selected = picked;
      else invalidChoices.push(issue.courseCode);
    }
    if (selected) {
      decided.ensureSlot(selected.slotIndex);
      decided.placed.set(issue.courseCode, selected.slotIndex);
    }
    const neededBy = neededByOf(issue.courseCode);
    resolved.push({
      ...issue,
      course,
      options,
      selected,
      neededBy,
      chosen: Boolean(choice && selected && sameTerm(selected, choice)),
      recommendation: recommended ? recommendationReason(recommended, options, neededBy) : null,
    });
  }

  const pushedBy = settle(decided, input);
  const result = evaluate(decided, input);
  // A failed course is taken again; a course not taken or blocked is moved
  const changeOf = new Map(issues.map((i) => [i.courseCode, i.reason === 'failed' ? 'retake' : 'moved']));

  const projected = {
    terms: projectedTimeline({ original, projection: decided, originalAt, pushedBy, changeOf, issues: resolved }),
    lastSemester: result.lastSemester,
    graduatesOnTime: result.graduatesOnTime,
    bachelor: result.bachelor,
    warnings: result.warnings,
  };

  const failedCount = resolved.filter((i) => i.reason === 'failed').length;
  const context = { academicStanding: input.academicStanding, failedCount };
  return {
    onTrack: issues.length === 0,
    issues: resolved.map(({ options, selected, course, ...issue }) => {
      const info = { ...issue, creditHours: course?.creditHours ?? 0 };
      const withExtras = (option) => ({ ...toOption(option), ...optionExtras(info, option, context) });
      const listed = options.map(withExtras);
      return {
        ...issue,
        courseName: course?.name ?? issue.courseCode,
        creditHours: course?.creditHours ?? null,
        courseType: course?.courseType ?? null,
        options: listed,
        selected: selected ? withExtras(selected) : null,
        hints: issueHints(info, listed, context),
      };
    }),
    original,
    projected,
    prerequisites: prerequisitesOf([...original.terms, ...projected.terms], courses),
    invalidChoices: [...new Set(invalidChoices)],
  };
}

// Every place an affected course can go (the first of each kind), each with what it does to the plan
function listOptions(decided, code, baseLength, input) {
  const probe = decided.clone();
  const from = probe.earliestIndex(code);
  if (from === Infinity) return [];
  const firstOfKind = new Map();
  for (let index = Math.max(from, probe.firstAhead); probe.ensureSlot(index); index++) {
    if (!probe.fits(code, index)) continue;
    const kind = optionKind(probe, index, baseLength);
    if (!firstOfKind.has(kind)) firstOfKind.set(kind, index);
    if (firstOfKind.has('extraSemester')) break;
  }
  const seen = new Set();
  return OPTION_KINDS.filter((kind) => firstOfKind.has(kind)).map((kind) => {
    const index = firstOfKind.get(kind);
    const trial = decided.clone();
    trial.ensureSlot(index);
    const slot = trial.slots[index];
    trial.placed.set(code, index);
    const pushedBy = settle(trial, input);
    const result = evaluate(trial, input);
    // The bachelor may have been postponed: name the option after where the course really ends up
    const finalKind = kind === 'withBachelor' && trial.bachelorIndex !== index ? optionKind(trial, index, baseLength) : kind;
    return {
      kind: finalKind,
      slotIndex: index,
      key: slot.key,
      academicYear: slot.academicYear,
      season: slot.season,
      name: slot.name,
      semester: slot.semester,
      graduationSemester: result.lastSemester,
      graduatesOnTime: result.graduatesOnTime,
      bachelorEligible: !result.bachelor || result.bachelor.eligible,
      pushedCourses: [...pushedBy.keys()],
      // Planned electives this option takes another elective instead of: [{ from, to }]
      swappedElectives: [...trial.swaps].map(([to, from]) => ({ from, to })),
      warnings: result.warnings,
      recommended: false,
    };
  }).filter((option) => !seen.has(option.kind) && seen.add(option.kind));
}

const toOption = ({ kind, academicYear, season, name, semester, graduationSemester, graduatesOnTime, bachelorEligible, pushedCourses, swappedElectives, warnings, recommended }) => ({
  kind,
  academicYear,
  season,
  name,
  semester,
  graduationSemester,
  graduatesOnTime,
  bachelorEligible,
  pushedCourses,
  swappedElectives,
  warnings,
  recommended,
});

// --- Plain-language help: extra hours (req 83) and hints --------------------------------------

const isOverLimit = (warning) => warning.includes('more than its limit');

// What an option costs and what to know about it, in plain words.
//   issue:   { reason, creditHours }
//   context: { academicStanding, failedCount }
// A course taken with the bachelor counts as extra hours (req 60), paid at req 83's prices: EGP 1,000
// an hour for a course taken again, EGP 800 for a new one. Probation students cannot get extra hours.
export function optionExtras(issue, option, { academicStanding } = {}) {
  const canGetExtra = canIncreaseAllowance(academicStanding);
  const hints = [];
  let extraHours = null;
  if (option.kind === 'withBachelor') {
    const price = issue.reason === 'failed' ? PRICE_REPEATED : PRICE_NEW;
    extraHours = { hours: issue.creditHours, fee: issue.creditHours * price, price };
    hints.push(
      canGetExtra
        ? 'Courses taken with the bachelor count as extra hours, which your Advisor has to approve.'
        : "Courses taken with the bachelor count as extra hours, and students on probation can't get extra hours. Talk to your Advisor before choosing this."
    );
  }
  if (option.warnings.some(isOverLimit)) {
    hints.push(
      canGetExtra
        ? 'A term goes over your credit-hour limit, so it needs extra hours approved by your Advisor.'
        : "A term goes over your credit-hour limit, and students on probation can't get extra hours. Ask your Advisor."
    );
  }
  if (option.kind === 'extraSemester') hints.push('This adds a semester to your studies.');
  return { extraHours, hints };
}

// What to know about an affected course whatever is picked: no option keeps graduation on time and
// it is the only failed course, so an exit exam (reqs 108-109) may be worth asking about
export function issueHints(issue, options, { failedCount } = {}) {
  const hints = [];
  if (issue.whatIf) return hints;
  if (issue.reason === 'failed' && failedCount === 1 && options.length && !options.some((o) => o.graduatesOnTime)) {
    hints.push('No option keeps you on time. You can ask your Advisor whether an exit exam for this course is possible.');
  }
  return hints;
}

// The prerequisites between the plan's courses (both plans), to show which courses depend on which:
// { 'CSEN 702': ['CSEN 601'], ... } (only courses that appear in the plans)
function prerequisitesOf(terms, courses) {
  const codes = new Set(terms.flatMap((t) => t.courses.map((c) => c.courseCode)));
  const links = {};
  for (const code of codes) {
    const needs = (courses.get(code)?.prerequisites ?? []).map((p) => p.code).filter((p) => codes.has(p));
    if (needs.length) links[code] = needs;
  }
  return links;
}

const toCourse = (course, code) => ({
  courseCode: code,
  courseName: course?.name ?? code,
  creditHours: course?.creditHours ?? 0,
  courseType: course?.courseType ?? null,
});

// The accepted plan as it stands, each course with what happened to it
function originalTimeline(input, courses, outcomes) {
  const currentKey = termKey(input.current);
  const placesByName = new Map(input.places.map((p) => [seasonLabel(p), p.semester]));
  const terms = input.planTerms
    .map((term) => {
      const key = termKey(term);
      const name = seasonLabel(term);
      const semester = key <= currentKey
        ? semesterOfStartedTerm(term, input.current, input.currentSemester)
        : (placesByName.get(name) ?? null);
      return {
        academicYear: term.academicYear,
        season: term.season,
        name,
        order: key,
        semester,
        phase: key < currentKey ? 'ended' : key === currentKey ? 'running' : 'ahead',
        courses: term.courses.map((c) => ({
          courseCode: c.courseCode,
          courseName: c.courseName,
          creditHours: c.creditHours,
          courseType: c.courseType,
          outcome: outcomes.get(c.courseCode) ?? 'planned',
        })),
      };
    })
    .filter((term) => term.courses.length)
    .sort((a, b) => a.order - b.order);
  const semesters = terms.map((t) => t.semester).filter((s) => s != null);
  const lastSemester = semesters.length ? Math.max(...semesters) : null;
  return { terms, lastSemester, graduatesOnTime: lastSemester == null || lastSemester <= GRADUATION_SEMESTER };
}

// The new path: terms that have ended stay as they happened; the running term and the ones ahead
// come from the projection, each course marked as kept, retaken (an affected course in its new
// place), moved (not taken or blocked, in its new place) or pushed (moved later because a course
// it needs moved). The running term also keeps the courses the student is taking.
function projectedTimeline({ original, projection, originalAt, pushedBy, changeOf, issues }) {
  const ended = original.terms.filter((term) => term.phase === 'ended');
  const running = original.terms.find((term) => term.phase === 'running');
  const taking = (running?.courses ?? [])
    .filter((c) => c.outcome === 'inProgress' || c.outcome === 'passed')
    .map(({ outcome, ...course }) => ({ ...course, outcome, change: null, from: null, because: null }));
  const plannedName = new Map(issues.map((i) => [i.courseCode, i.plannedTerm ? seasonLabel(i.plannedTerm) : null]));
  // Each term keeps the accepted plan's order: its courses that stay where they were come first, in
  // that order, then the courses that moved into it (by code)
  const planOrder = new Map(original.terms.map((t) => [t.name, new Map(t.courses.map((c, i) => [c.courseCode, i]))]));
  const inPlanOrder = (name) => (a, b) => {
    const order = planOrder.get(name);
    const at = (code) => order?.get(code) ?? Infinity;
    return at(a) - at(b) || a.localeCompare(b);
  };
  const open = projection.slots
    .map((slot, index) => {
      const codes = [...projection.placed].filter(([, i]) => i === index).map(([code]) => code).sort(inPlanOrder(slot.name));
      return {
        academicYear: slot.academicYear,
        season: slot.season,
        name: slot.name,
        order: slot.key,
        semester: slot.semester,
        phase: slot.phase,
        added: slot.extension,
        isBachelor: index === projection.bachelorIndex,
        afterGraduation: slot.semester > GRADUATION_SEMESTER,
        maxHours: slot.maxHours,
        courses: [...(slot.phase === 'running' ? taking : []), ...codes.map((code) => {
          const from = originalAt.has(code) ? projection.slots[originalAt.get(code)]?.name : plannedName.get(code);
          let change = null;
          if (changeOf.has(code)) change = changeOf.get(code);
          else if (projection.swaps.has(code)) change = 'swapped';
          else if (originalAt.has(code) && originalAt.get(code) !== index) change = 'pushed';
          return {
            ...toCourse(projection.courses.get(code), code),
            change,
            from: change ? (from ?? null) : null,
            because: change === 'pushed' ? (pushedBy.get(code) ?? null) : null,
            // A swapped elective: the planned elective it is taken instead of
            replaces: change === 'swapped' ? projection.swaps.get(code) : null,
          };
        })],
      };
    })
    .filter((term) => term.courses.length || term.phase === 'running');
  return [...ended, ...open].map((term) => ({
    ...term,
    creditHours: term.courses.reduce((sum, c) => sum + (c.creditHours ?? 0), 0),
  }));
}

// --- Notifications ------------------------------------------------------------------

// One off-plan course as a key, e.g. "CSEN 601:failed". The same course can come back with a new
// reason (CSEN 702 blocked this term, then not taken once the term ends), which is news again.
export const issueKey = ({ courseCode, reason }) => `${courseCode}:${reason}`;

// The off-plan courses the student and their Advisor were not told about yet
export function unreportedIssues(issues, notifiedKeys) {
  const told = new Set(notifiedKeys);
  return issues.filter((issue) => !told.has(issueKey(issue)));
}

// Same items, in any order (issue keys, or saved choices as "courseCode@season academicYear")
export function sameKeys(a, b) {
  const set = new Set(a);
  return set.size === new Set(b).size && b.every((key) => set.has(key));
}

export const choiceKey = ({ courseCode, academicYear, season }) => `${courseCode}@${season} ${academicYear}`;

function describeIssue(issue) {
  if (issue.reason === 'failed') return `${issue.courseCode} failed${issue.grade ? ` (${issue.grade})` : ''}`;
  if (issue.reason === 'notTaken') return `${issue.courseCode} was not taken`;
  return `${issue.courseCode} is blocked (it needs ${issue.because})`;
}

// What the student and their Advisor are told when the accepted plan drifts.
//   student:      { fullName, studentId }
//   newIssues:    the off-plan courses not reported before (from unreportedIssues)
//   bestPath:     the projected path with every recommended option ({ graduatesOnTime, lastSemester })
//   hasSavedPath: the student already saved a recovery path for earlier issues
export function driftNotifications(student, newIssues, bestPath, hasSavedPath) {
  const what = shortList(newIssues.map(describeIssue), 6);
  const outlook = bestPath.graduatesOnTime
    ? 'still graduate on time'
    : `finish in semester ${bestPath.lastSemester}, later than planned`;
  return {
    student: {
      title: 'Your graduation plan is off track',
      message:
        `${what}. Your accepted plan stays as it is. With the recommended options you ${outlook}. ` +
        'Open your graduation plan to see every option and choose how to get back on track.',
    },
    advisor: {
      title: 'A student is off their graduation plan',
      message:
        `${student.fullName} (${student.studentId}) is off their accepted graduation plan: ${what}. ` +
        `With the recommended options they ${outlook}. ` +
        (hasSavedPath
          ? 'Their saved recovery path does not cover this yet.'
          : 'They have not chosen a recovery path yet.'),
    },
  };
}

// The student's pick for every affected course, next to the recommended one:
// [{ courseCode, name, recommended, recommendedName }]
export function picksOf(issues) {
  return issues
    .filter((issue) => issue.selected)
    .map((issue) => {
      const best = issue.options.find((option) => option.recommended);
      return {
        courseCode: issue.courseCode,
        name: issue.selected.name,
        recommended: issue.selected.recommended,
        recommendedName: best?.name ?? null,
      };
    });
}

// What the Advisor is told when the student saves a recovery path.
//   picks:     from picksOf
//   projected: the new path ({ graduatesOnTime, lastSemester })
//   isChange:  the student had already saved a path for this plan
export function recoveryChoiceNotification(student, picks, projected, isChange) {
  const moves = picks
    .map((p) => `${p.courseCode} → ${p.name}` + (p.recommended ? ' (recommended)' : ` (recommended: ${p.recommendedName})`))
    .join('; ');
  const differ = picks.filter((p) => !p.recommended).length;
  const followed = differ === 0
    ? 'Every pick follows the recommendation.'
    : `${differ} of ${picks.length} ${picks.length === 1 ? 'pick differs' : 'picks differ'} from the recommendation.`;
  const graduation = projected.graduatesOnTime
    ? 'They still graduate on time.'
    : `They now finish in semester ${projected.lastSemester}.`;
  return {
    title: isChange ? 'A student changed their recovery path' : 'A student chose a recovery path',
    message:
      `${student.fullName} (${student.studentId}) ${isChange ? 'changed' : 'chose'} how to get back on track: ${moves}. ` +
      `${followed} ${graduation} Their accepted graduation plan is unchanged.`,
  };
}
