// Unit tests for the pure graduation-plan rules (reqs 103-107). The allowance itself is req 59's,
// tested in advising.rules.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canViewPlan,
  checkComplete,
  checkGraduatingWithinYear,
  exitExamCandidate,
  checkPlacements,
  electivesStillNeeded,
  nextPlanTerms,
  pickCurrentTerm,
  planHourTerms,
} from '../src/modules/graduation_plans/graduation_plans.rules.js';

const course = (code, extra = {}) => ({
  code,
  name: `${code} name`,
  creditHours: 4,
  courseType: 'core',
  offeringSeasons: ['Winter', 'Spring'],
  prerequisites: [],
  ...extra,
});

// Plan made during Winter 2026/2027
const PLACES = nextPlanTerms({ academicYear: '2026/2027', season: 'Winter' });
const LIMITS = [
  { name: 'Spring 2026/2027', seasons: ['Spring'], maxHours: 30 },
  { name: 'Summer 2026/2027', seasons: ['Summer Round 1', 'Summer Round 2'], maxHours: 30 },
  { name: 'Winter 2027/2028', seasons: ['Winter'], maxHours: 30 },
];

const check = (assignments, overrides = {}) =>
  checkPlacements({
    assignments,
    places: PLACES,
    remainingCourses: [course('CSEN 701'), course('CSEN 702', { prerequisites: [{ code: 'CSEN 701' }] })],
    passedCodes: [],
    currentCodes: [],
    hourLimits: LIMITS,
    ...overrides,
  });

// --- Plan terms ----------------------------------------------------------------

test('during Winter the plan is Spring, both Summer rounds, then next Winter', () => {
  assert.deepEqual(PLACES, [
    { academicYear: '2026/2027', season: 'Spring' },
    { academicYear: '2026/2027', season: 'Summer Round 1' },
    { academicYear: '2026/2027', season: 'Summer Round 2' },
    { academicYear: '2027/2028', season: 'Winter' },
  ]);
});

test('during Spring the plan is Summer, then next Winter and Spring', () => {
  assert.deepEqual(nextPlanTerms({ academicYear: '2026/2027', season: 'Spring' }), [
    { academicYear: '2026/2027', season: 'Summer Round 1' },
    { academicYear: '2026/2027', season: 'Summer Round 2' },
    { academicYear: '2027/2028', season: 'Winter' },
    { academicYear: '2027/2028', season: 'Spring' },
  ]);
});

test('during Summer Round 1 the running Summer is skipped', () => {
  assert.deepEqual(nextPlanTerms({ academicYear: '2026/2027', season: 'Summer Round 1' }), [
    { academicYear: '2027/2028', season: 'Winter' },
    { academicYear: '2027/2028', season: 'Spring' },
    { academicYear: '2027/2028', season: 'Summer Round 1' },
    { academicYear: '2027/2028', season: 'Summer Round 2' },
  ]);
});

test('the current term is the newest one that has started, even between terms', () => {
  const terms = [
    { academicYear: '2026/2027', season: 'Spring', startDate: '2027-02-06' },
    { academicYear: '2026/2027', season: 'Winter', startDate: '2026-09-12' },
    { academicYear: '2025/2026', season: 'Spring', startDate: '2026-02-06' },
  ];
  assert.equal(pickCurrentTerm(terms, new Date('2027-01-30')).season, 'Winter');
  assert.equal(pickCurrentTerm(terms, new Date('2027-03-01')).season, 'Spring');
  assert.equal(pickCurrentTerm(terms, new Date('2020-01-01')), null);
});

// --- Credit-hour limits ----------------------------------------------------------

test('both Summer rounds share one limit; Winter and Spring advance the semester', () => {
  assert.deepEqual(
    planHourTerms(PLACES, 7).map(({ name, seasons, semester }) => ({ name, seasons, semester })),
    [
      { name: 'Spring 2026/2027', seasons: ['Spring'], semester: 8 },
      { name: 'Summer 2026/2027', seasons: ['Summer Round 1', 'Summer Round 2'], semester: 8 },
      { name: 'Winter 2027/2028', seasons: ['Winter'], semester: 9 },
    ]
  );
});

// --- Placements ------------------------------------------------------------------

test('valid placements in order give no errors, and an empty plan is a valid draft', () => {
  assert.deepEqual(check([{ courseCode: 'CSEN 701', season: 'Spring' }, { courseCode: 'CSEN 702', season: 'Winter' }]), []);
  assert.deepEqual(check([]), []);
});

test('a course outside its offering season is rejected', () => {
  const [error] = check([{ courseCode: 'CSEN 701', season: 'Summer Round 1' }]);
  assert.match(error, /CSEN 701 is not offered in Summer Round 1 2026\/2027/);
});

test('a Summer course may go in either round', () => {
  const summer = { remainingCourses: [course('HUMA 1', { offeringSeasons: ['Summer'] })] };
  assert.deepEqual(check([{ courseCode: 'HUMA 1', season: 'Summer Round 1' }], summer), []);
  assert.deepEqual(check([{ courseCode: 'HUMA 1', season: 'Summer Round 2' }], summer), []);
});

test('a prerequisite must be passed, current, or in an earlier term', () => {
  assert.match(check([{ courseCode: 'CSEN 702', season: 'Spring' }])[0], /requires CSEN 701/);
  assert.match(
    check([{ courseCode: 'CSEN 701', season: 'Spring' }, { courseCode: 'CSEN 702', season: 'Spring' }])[0],
    /must come after its prerequisite CSEN 701/
  );
  assert.deepEqual(check([{ courseCode: 'CSEN 702', season: 'Spring' }], { passedCodes: ['CSEN 701'] }), []);
  assert.deepEqual(check([{ courseCode: 'CSEN 702', season: 'Spring' }], { currentCodes: ['CSEN 701'] }), []);
});

test('Summer Round 1 counts as earlier than Round 2 for prerequisites', () => {
  const summer = {
    remainingCourses: [
      course('A 1', { offeringSeasons: ['Summer'] }),
      course('A 2', { offeringSeasons: ['Summer'], prerequisites: [{ code: 'A 1' }] }),
    ],
  };
  assert.deepEqual(
    check([{ courseCode: 'A 1', season: 'Summer Round 1' }, { courseCode: 'A 2', season: 'Summer Round 2' }], summer),
    []
  );
});

test('passed, unknown and repeated courses are rejected', () => {
  assert.match(check([{ courseCode: 'MATH 101', season: 'Spring' }])[0], /not a remaining course/);
  assert.match(
    check([{ courseCode: 'CSEN 701', season: 'Spring' }, { courseCode: 'CSEN 701', season: 'Winter' }])[0],
    /assigned more than once/
  );
});

test('a term above its credit-hour limit is rejected; both Summer rounds count together', () => {
  const remainingCourses = ['S 1', 'S 2', 'S 3'].map((code) => course(code, { offeringSeasons: ['Summer'] }));
  const limits = [{ name: 'Summer 2026/2027', seasons: ['Summer Round 1', 'Summer Round 2'], maxHours: 8 }];
  const errors = check(
    [
      { courseCode: 'S 1', season: 'Summer Round 1' },
      { courseCode: 'S 2', season: 'Summer Round 2' },
      { courseCode: 'S 3', season: 'Summer Round 2' },
    ],
    { remainingCourses, hourLimits: limits }
  );
  assert.deepEqual(errors, ['Summer 2026/2027 has 12 credit hours, above its limit of 8']);
});

test('4 electives is a minimum: placing more than needed is allowed', () => {
  const codes = ['E 1', 'E 2', 'E 3', 'E 4', 'E 5'];
  const remainingCourses = codes.map((code) => course(code, { courseType: 'elective' }));
  const assignments = codes.map((courseCode, i) => ({ courseCode, season: i < 3 ? 'Spring' : 'Winter' }));
  assert.deepEqual(check(assignments, { remainingCourses }), []);
});

// --- Graduating within one year (two semesters and one Summer) ----------------------

const ELECTIVES = ['E 1', 'E 2', 'E 3', 'E 4'].map((code) => course(code, { courseType: 'elective' }));
const within = (remainingCourses, extra = {}) =>
  checkGraduatingWithinYear({ remainingCourses, passedElectives: 0, hourLimits: LIMITS, ...extra });

test('a student whose remaining courses fit the plan terms can get a plan', () => {
  assert.deepEqual(within([course('A 1'), course('A 2'), ...ELECTIVES]), []);
});

test('a course offered in none of the plan terms makes a plan impossible', () => {
  assert.deepEqual(within([course('A 1', { offeringSeasons: [] }), ...ELECTIVES]), [
    "A 1 not offered in any of the plan's terms",
  ]);
});

test('too few electives offered to reach 4 makes a plan impossible', () => {
  assert.deepEqual(within(ELECTIVES.slice(0, 2)), ["4 more elective(s) are needed but only 2 are offered in the plan's terms"]);
  assert.deepEqual(within(ELECTIVES.slice(0, 2), { passedElectives: 2 }), []);
});

test('courses that fit only one term must fit its limit', () => {
  const springOnly = ['S 1', 'S 2'].map((code) => course(code, { offeringSeasons: ['Spring'], creditHours: 16 }));
  assert.deepEqual(within([...springOnly, ...ELECTIVES]), [
    'Spring 2026/2027 needs 32 credit hours of courses offered only then, above its limit of 30',
  ]);
});

test('all remaining hours must fit the terms together', () => {
  const big = ['B 1', 'B 2', 'B 3', 'B 4'].map((code) => course(code, { creditHours: 20 }));
  assert.deepEqual(within([...big, ...ELECTIVES]), [
    "The remaining courses need at least 96 credit hours, more than the 90 allowed in the plan's terms",
  ]);
});

test('electives still needed to reach the minimum of 4', () => {
  assert.equal(electivesStillNeeded(0), 4);
  assert.equal(electivesStillNeeded(3), 1);
  assert.equal(electivesStillNeeded(6), 0);
});

// --- Req 107: complete enough to submit ----------------------------------------------

const complete = (assignments, extra = {}) =>
  checkComplete({
    assignments,
    remainingCourses: [course('C 1'), course('C 2'), ...ELECTIVES],
    failedCodes: [],
    passedElectives: 0,
    approvedExitExamCodes: [],
    ...extra,
  });
const ALL = ['C 1', 'C 2', 'E 1', 'E 2', 'E 3', 'E 4'].map((courseCode) => ({ courseCode, season: 'Spring' }));

test('a plan with every course and 4 electives can be submitted', () => {
  assert.deepEqual(complete(ALL), []);
});

test('an unassigned course or too few electives blocks submission', () => {
  assert.deepEqual(complete(ALL.filter((a) => a.courseCode !== 'C 2' && a.courseCode !== 'E 4')), [
    'Every remaining course must be assigned to a term; not assigned: C 2',
    'At least 4 electives are required; the student has passed 0 and the plan assigns 3',
  ]);
  // Electives already passed count toward the 4
  assert.deepEqual(complete(ALL.filter((a) => a.courseCode !== 'E 4'), { passedElectives: 1 }), []);
});

test('the only unassigned course may be a failed one with an approved exit exam', () => {
  const withoutC2 = ALL.filter((a) => a.courseCode !== 'C 2');
  assert.deepEqual(complete(withoutC2, { failedCodes: ['C 2'], approvedExitExamCodes: ['C 2'] }), []);
  // Not failed, or no approved exit exam: still blocked
  assert.equal(complete(withoutC2, { approvedExitExamCodes: ['C 2'] }).length, 1);
  assert.equal(complete(withoutC2, { failedCodes: ['C 2'] }).length, 1);
  // Two unassigned courses: an exit exam covers only one
  const withoutBoth = ALL.filter((a) => !['C 1', 'C 2'].includes(a.courseCode));
  assert.equal(complete(withoutBoth, { failedCodes: ['C 1', 'C 2'], approvedExitExamCodes: ['C 2'] }).length, 1);
});

test('the exit-exam candidate is the single unassigned failed course', () => {
  const remainingCourses = [course('C 1'), course('C 2')];
  const one = [{ courseCode: 'C 1', season: 'Spring' }];
  assert.equal(exitExamCandidate({ assignments: one, remainingCourses, failedCodes: ['C 2'] }), 'C 2');
  assert.equal(exitExamCandidate({ assignments: one, remainingCourses, failedCodes: [] }), null);
  assert.equal(exitExamCandidate({ assignments: [], remainingCourses, failedCodes: ['C 1', 'C 2'] }), null);
});

// --- Req 106: who sees a plan --------------------------------------------------------

test('a draft is visible only to its creating Advisor', () => {
  const plan = { createdBy: 'a1', student: 's1', status: 'Draft' };
  assert.equal(canViewPlan({ id: 'a1', role: 'advisor' }, plan), true);
  assert.equal(canViewPlan({ id: 'a2', role: 'advisor' }, plan), false);
  assert.equal(canViewPlan({ id: 'c1', role: 'coordinator' }, plan), false);
  assert.equal(canViewPlan({ id: 's1', role: 'student' }, plan), false);
});

test('a submitted plan is visible to its Advisor and Coordinators; an accepted one to the student too', () => {
  const submitted = { createdBy: 'a1', student: 's1', status: 'Submitted' };
  assert.equal(canViewPlan({ id: 'c1', role: 'coordinator' }, submitted), true);
  assert.equal(canViewPlan({ id: 'a2', role: 'advisor' }, submitted), false);
  assert.equal(canViewPlan({ id: 's1', role: 'student' }, submitted), false);
  const accepted = { ...submitted, status: 'Accepted' };
  assert.equal(canViewPlan({ id: 's1', role: 'student' }, accepted), true);
  assert.equal(canViewPlan({ id: 's2', role: 'student' }, accepted), false);
  assert.equal(canViewPlan({ id: 'x', role: 'administrator' }, accepted), false);
});
