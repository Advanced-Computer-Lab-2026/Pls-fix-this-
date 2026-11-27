// Unit tests for the pure graduation-plan rules (reqs 103-107). The allowance itself is req 59's,
// tested in advising.rules.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bachelorEligibilityProblems,
  shortList,
  bachelorTermOf,
  canViewPlan,
  checkBachelorTerm,
  doneBeforeBachelor,
  isBachelorHuma,
  scheduledBachelorProblems,
  suggestBachelorTerm,
  checkComplete,
  checkPlacements,
  electivesStillNeeded,
  exitExamCandidate,
  graduatesOnTime,
  isEditable,
  lastPlannedSemester,
  pickCurrentTerm,
  planHourTerms,
  planPlaces,
} from '../src/modules/graduation_plans/graduation_plans.rules.js';

const WINTER = { academicYear: '2026/2027', season: 'Winter' };
const SPRING = { academicYear: '2026/2027', season: 'Spring' };
const short = (places) => places.map((p) => `${p.season} ${p.academicYear} (${p.semester})`);

const course = (code, extra = {}) => ({
  code,
  name: `${code} name`,
  creditHours: 4,
  courseType: 'core',
  offeringSeasons: ['Winter', 'Spring'],
  prerequisites: [],
  ...extra,
});

// --- Plan terms: every term until semester 10 --------------------------------------

test('semester 5 during Winter: every term until semester 10, a Summer after each Spring', () => {
  assert.deepEqual(short(planPlaces({ current: WINTER, currentSemester: 5 })), [
    'Spring 2026/2027 (6)',
    'Summer Round 1 2026/2027 (6)',
    'Summer Round 2 2026/2027 (6)',
    'Winter 2027/2028 (7)',
    'Spring 2027/2028 (8)',
    'Summer Round 1 2027/2028 (8)',
    'Summer Round 2 2027/2028 (8)',
    'Winter 2028/2029 (9)',
    'Spring 2028/2029 (10)',
    'Summer Round 1 2028/2029 (10)',
    'Summer Round 2 2028/2029 (10)',
  ]);
});

test('a plan whose semester 10 is a Winter ends there: Summers only follow a Spring', () => {
  assert.deepEqual(short(planPlaces({ current: WINTER, currentSemester: 8 })), [
    'Spring 2026/2027 (9)',
    'Summer Round 1 2026/2027 (9)',
    'Summer Round 2 2026/2027 (9)',
    'Winter 2027/2028 (10)',
  ]);
});

test('during Spring the plan starts with the Summer after it', () => {
  assert.deepEqual(short(planPlaces({ current: SPRING, currentSemester: 9 })), [
    'Summer Round 1 2026/2027 (9)',
    'Summer Round 2 2026/2027 (9)',
    'Winter 2027/2028 (10)',
  ]);
});

test('semester 10 or later starts at the next term only', () => {
  // During Winter: the next semester (11) and its Summer
  assert.deepEqual(short(planPlaces({ current: WINTER, currentSemester: 10 })), [
    'Spring 2026/2027 (11)',
    'Summer Round 1 2026/2027 (11)',
    'Summer Round 2 2026/2027 (11)',
  ]);
  // During Spring of semester 10: only the Summer after it
  assert.deepEqual(short(planPlaces({ current: SPRING, currentSemester: 10 })), [
    'Summer Round 1 2026/2027 (10)',
    'Summer Round 2 2026/2027 (10)',
  ]);
});

test('each added semester adds the next term (and the Summer after a Spring)', () => {
  assert.deepEqual(short(planPlaces({ current: WINTER, currentSemester: 8, extraSemesters: 1 })).slice(4), [
    'Spring 2027/2028 (11)',
    'Summer Round 1 2027/2028 (11)',
    'Summer Round 2 2027/2028 (11)',
  ]);
  assert.deepEqual(short(planPlaces({ current: WINTER, currentSemester: 8, extraSemesters: 2 })).slice(7), [
    'Winter 2028/2029 (12)',
  ]);
});

test('during Summer Round 1 the running Summer is skipped', () => {
  const places = planPlaces({ current: { academicYear: '2026/2027', season: 'Summer Round 1' }, currentSemester: 9 });
  assert.deepEqual(short(places), ['Winter 2027/2028 (10)']);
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

// --- Credit-hour limits ------------------------------------------------------------

test('both Summer rounds share one limit, with the semester of the Spring before them', () => {
  assert.deepEqual(planHourTerms(planPlaces({ current: WINTER, currentSemester: 8 })), [
    { name: 'Spring 2026/2027', academicYear: '2026/2027', places: ['Spring 2026/2027'], semester: 9 },
    {
      name: 'Summer 2026/2027',
      academicYear: '2026/2027',
      places: ['Summer Round 1 2026/2027', 'Summer Round 2 2026/2027'],
      semester: 9,
    },
    { name: 'Winter 2027/2028', academicYear: '2027/2028', places: ['Winter 2027/2028'], semester: 10 },
  ]);
});

// --- Placements --------------------------------------------------------------------

// Semester 8 during Winter 2026/2027: Spring 26/27, Summer 26/27 (2 rounds), Winter 27/28
const PLACES = planPlaces({ current: WINTER, currentSemester: 8 });
const LIMITS = planHourTerms(PLACES).map((term) => ({ ...term, maxHours: 30 }));
const at = (courseCode, season, academicYear = season === 'Winter' ? '2027/2028' : '2026/2027') => ({
  courseCode,
  academicYear,
  season,
});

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

test('valid placements in order give no errors, and an empty plan is a valid draft', () => {
  assert.deepEqual(check([at('CSEN 701', 'Spring'), at('CSEN 702', 'Winter')]), []);
  assert.deepEqual(check([]), []);
});

test('a course outside its offering season is rejected', () => {
  const [error] = check([at('CSEN 701', 'Summer Round 1')]);
  assert.match(error, /CSEN 701 isn't offered in Summer Round 1 2026\/2027/);
});

test('a placement in a term that is not in the plan is rejected', () => {
  assert.deepEqual(check([at('CSEN 701', 'Spring', '2027/2028')]), [
    "CSEN 701 is assigned to Spring 2027/2028, which is not one of the plan's terms",
  ]);
});

test('a Summer course may go in either round', () => {
  const summer = { remainingCourses: [course('HUMA 1', { offeringSeasons: ['Summer'] })] };
  assert.deepEqual(check([at('HUMA 1', 'Summer Round 1')], summer), []);
  assert.deepEqual(check([at('HUMA 1', 'Summer Round 2')], summer), []);
});

test('a prerequisite must be passed, current, or in an earlier term', () => {
  assert.match(check([at('CSEN 702', 'Spring')])[0], /needs CSEN 701 first/);
  assert.match(
    check([at('CSEN 701', 'Spring'), at('CSEN 702', 'Spring')])[0],
    /needs CSEN 701 in an earlier term/
  );
  assert.deepEqual(check([at('CSEN 702', 'Spring')], { passedCodes: ['CSEN 701'] }), []);
  assert.deepEqual(check([at('CSEN 702', 'Spring')], { currentCodes: ['CSEN 701'] }), []);
});

test('Summer Round 1 counts as earlier than Round 2 for prerequisites', () => {
  const summer = {
    remainingCourses: [
      course('A 1', { offeringSeasons: ['Summer'] }),
      course('A 2', { offeringSeasons: ['Summer'], prerequisites: [{ code: 'A 1' }] }),
    ],
  };
  assert.deepEqual(check([at('A 1', 'Summer Round 1'), at('A 2', 'Summer Round 2')], summer), []);
});

test('passed, unknown and repeated courses are rejected', () => {
  assert.match(check([at('MATH 101', 'Spring')])[0], /not a remaining course/);
  assert.match(check([at('CSEN 701', 'Spring'), at('CSEN 701', 'Winter')])[0], /assigned more than once/);
});

test('a term above its credit-hour limit is rejected; both Summer rounds count together', () => {
  const remainingCourses = ['S 1', 'S 2', 'S 3'].map((code) => course(code, { offeringSeasons: ['Summer'] }));
  const hourLimits = LIMITS.map((l) => (l.name.startsWith('Summer') ? { ...l, maxHours: 8 } : l));
  const errors = check(
    [at('S 1', 'Summer Round 1'), at('S 2', 'Summer Round 2'), at('S 3', 'Summer Round 2')],
    { remainingCourses, hourLimits }
  );
  assert.deepEqual(errors, ['Summer 2026/2027 is over its limit: 12 of 8 credit hours']);
});

test('4 electives is a minimum: placing more than needed is allowed', () => {
  const codes = ['E 1', 'E 2', 'E 3', 'E 4', 'E 5'];
  const remainingCourses = codes.map((code) => course(code, { courseType: 'elective' }));
  const assignments = codes.map((code, i) => at(code, i < 3 ? 'Spring' : 'Winter'));
  assert.deepEqual(check(assignments, { remainingCourses }), []);
});

test('electives still needed to reach the minimum of 4', () => {
  assert.equal(electivesStillNeeded(0), 4);
  assert.equal(electivesStillNeeded(3), 1);
  assert.equal(electivesStillNeeded(6), 0);
});

// --- Graduating on time ------------------------------------------------------------

test('a course placed after semester 10 means not graduating on time', () => {
  const places = planPlaces({ current: WINTER, currentSemester: 8, extraSemesters: 1 });
  assert.equal(graduatesOnTime({ assignments: [at('A', 'Winter')], places }), true); // semester 10
  assert.equal(graduatesOnTime({ assignments: [at('A', 'Spring', '2027/2028')], places }), false); // 11
  assert.equal(graduatesOnTime({ assignments: [], places }), true);
});

// --- Req 107: complete enough to submit --------------------------------------------

const ELECTIVES = ['E 1', 'E 2', 'E 3', 'E 4'].map((code) => course(code, { courseType: 'elective' }));
const complete = (assignments, extra = {}) =>
  checkComplete({
    assignments,
    remainingCourses: [course('C 1'), course('C 2'), ...ELECTIVES],
    failedCodes: [],
    passedElectives: 0,
    approvedExitExamCodes: [],
    bachelorTerm: { academicYear: '2027/2028', season: 'Spring' },
    ...extra,
  });
const ALL = ['C 1', 'C 2', 'E 1', 'E 2', 'E 3', 'E 4'].map((code) => at(code, 'Spring'));

test('a plan with every course and 4 electives can be submitted', () => {
  assert.deepEqual(complete(ALL), []);
});

test('an unassigned course or too few electives blocks submission', () => {
  assert.deepEqual(complete(ALL.filter((a) => a.courseCode !== 'C 2' && a.courseCode !== 'E 4')), [
    '1 course still to place: C 2',
    '1 more elective needed: 4 are required (0 passed, 3 in the plan)',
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
  const one = [at('C 1', 'Spring')];
  assert.equal(exitExamCandidate({ assignments: one, remainingCourses, failedCodes: ['C 2'] }), 'C 2');
  assert.equal(exitExamCandidate({ assignments: one, remainingCourses, failedCodes: [] }), null);
  assert.equal(exitExamCandidate({ assignments: [], remainingCourses, failedCodes: ['C 1', 'C 2'] }), null);
});

// --- Reqs 106, 110: who sees a plan --------------------------------------------------

test("a private draft is visible only to the student's assigned Advisor", () => {
  const plan = { student: 's1', status: 'Draft', createdBy: 'a1' };
  assert.equal(canViewPlan({ id: 'a1', role: 'advisor' }, plan, 'a1'), true);
  assert.equal(canViewPlan({ id: 'a2', role: 'advisor' }, plan, 'a2'), true); // the student's new Advisor carries it on
  assert.equal(canViewPlan({ id: 'a1', role: 'advisor' }, plan, 'a2'), false); // the old Advisor no longer sees it
  assert.equal(canViewPlan({ id: 'a1', role: 'advisor' }, plan, null), false); // no Advisor assigned: nobody
  assert.equal(canViewPlan({ id: 'c1', role: 'coordinator' }, plan, 'a1'), false);
  assert.equal(canViewPlan({ id: 's1', role: 'student' }, plan, 'a1'), false);
});

test('a submitted plan: the Advisor who submitted it and every Coordinator; accepted, the student too', () => {
  const submitted = { student: 's1', status: 'Submitted', createdBy: 'a1', submittedBy: 'a1' };
  assert.equal(canViewPlan({ id: 'a1', role: 'advisor' }, submitted, 'a1'), true);
  assert.equal(canViewPlan({ id: 'c1', role: 'coordinator' }, submitted, 'a1'), true);
  assert.equal(canViewPlan({ id: 'a3', role: 'advisor' }, submitted, 'a1'), false); // another Advisor
  assert.equal(canViewPlan({ id: 's1', role: 'student' }, submitted, 'a1'), false);
  const accepted = { ...submitted, status: 'Accepted' };
  assert.equal(canViewPlan({ id: 's1', role: 'student' }, accepted, 'a1'), true);
  assert.equal(canViewPlan({ id: 's2', role: 'student' }, accepted, 'a1'), false);
  assert.equal(canViewPlan({ id: 'x', role: 'administrator' }, accepted, 'a1'), false);
});

test("after a reassignment, the submitting Advisor and the student's new Advisor both see it", () => {
  const rejected = { student: 's1', status: 'Rejected', createdBy: 'a1', submittedBy: 'a1' };
  assert.equal(canViewPlan({ id: 'a1', role: 'advisor' }, rejected, 'a2'), true); // submitted it
  assert.equal(canViewPlan({ id: 'a2', role: 'advisor' }, rejected, 'a2'), true); // corrects it now
  assert.equal(canViewPlan({ id: 'a3', role: 'advisor' }, rejected, 'a2'), false);
  assert.equal(canViewPlan({ id: 'c1', role: 'coordinator' }, rejected, 'a2'), true);
});

test('drafts and rejected plans can be changed; submitted and accepted ones cannot', () => {
  assert.deepEqual(
    ['Draft', 'Rejected', 'Submitted', 'Accepted'].map((status) => isEditable({ status })),
    [true, true, false, false]
  );
});

test('the last planned semester is the latest one with a course', () => {
  const places = planPlaces({ current: WINTER, currentSemester: 8, extraSemesters: 1 });
  assert.equal(lastPlannedSemester({ assignments: [at('A', 'Spring'), at('B', 'Winter')], places }), 10);
  assert.equal(lastPlannedSemester({ assignments: [at('A', 'Spring', '2027/2028')], places }), 11);
  assert.equal(lastPlannedSemester({ assignments: [], places }), null);
});

// --- The bachelor semester (req 60's limits, req 59's eligibility) -----------------------

test('the suggested bachelor semester is the Winter or Spring term of semester 8', () => {
  assert.deepEqual(suggestBachelorTerm(planPlaces({ current: WINTER, currentSemester: 5 })), { academicYear: '2027/2028', season: 'Spring' });
  assert.equal(suggestBachelorTerm(planPlaces({ current: WINTER, currentSemester: 8 })), null);
});

test('only German, Seminar, Introduction to Management and Project Management are humanities', () => {
  assert.deepEqual(['DE 202', 'HUMA 1002', 'MNGT 601', 'RPW 401', 'CSEN 701'].map(isBachelorHuma), [true, true, true, false, false]);
});

test('the bachelor semester takes at most 2 core courses and 2 humanities, nothing else', () => {
  const bachelorTerm = { academicYear: '2026/2027', season: 'Spring' };
  const remainingCourses = [
    course('CSEN 1'), course('CSEN 2'), course('CSEN 3'),
    course('DE 1', { courseType: 'huma' }), course('HUMA 1', { courseType: 'huma' }), course('MNGT 1', { courseType: 'huma' }),
    course('E 1', { courseType: 'elective' }),
  ];
  const ok = ['CSEN 1', 'CSEN 2', 'DE 1', 'HUMA 1'].map((c) => at(c, 'Spring'));
  assert.deepEqual(checkBachelorTerm({ bachelorTerm, assignments: ok, places: PLACES, remainingCourses }), []);
  const tooMany = [...ok, at('CSEN 3', 'Spring'), at('MNGT 1', 'Spring'), at('E 1', 'Spring')];
  const errors = checkBachelorTerm({ bachelorTerm, assignments: tooMany, places: PLACES, remainingCourses });
  assert.equal(errors.length, 3);
  assert.match(errors[0], /Only core courses and humanities can go in the bachelor semester.*E 1/);
  assert.match(errors[1], /Too many humanities in the bachelor semester.*: 3, at most 2/);
  assert.match(errors[2], /Too many core courses in the bachelor semester.*: 3, at most 2/);
});

test('the bachelor semester must be a Winter or Spring term of the plan', () => {
  assert.match(checkBachelorTerm({ bachelorTerm: { academicYear: '2026/2027', season: 'Summer Round 1' }, assignments: [], places: PLACES })[0], /Winter or Spring/);
  assert.match(checkBachelorTerm({ bachelorTerm: { academicYear: '2030/2031', season: 'Spring' }, assignments: [], places: PLACES })[0], /not one of the plan's terms/);
});

test('the bachelor semester has no credit-hour limit', () => {
  const bachelorTerm = { academicYear: '2026/2027', season: 'Spring' };
  const remainingCourses = ['A', 'B'].map((c) => course(c, { creditHours: 20 }));
  const assignments = [at('A', 'Spring'), at('B', 'Spring')];
  const hourLimits = LIMITS;
  assert.match(check(assignments, { remainingCourses, hourLimits })[0], /is over its limit/);
  assert.deepEqual(check(assignments, { remainingCourses, hourLimits, bachelorTerm }), []);
});

test('courses placed before the bachelor semester count as done for its eligibility', () => {
  const done = doneBeforeBachelor({
    bachelorTerm: { academicYear: '2027/2028', season: 'Winter' },
    assignments: [at('A', 'Spring'), at('B', 'Winter')],
    places: PLACES,
    passedCodes: ['P'],
    currentCodes: ['C'],
  });
  assert.deepEqual(done.sort(), ['A', 'C', 'P']);
});

test('the bachelor semester is where BACH 800 is placed', () => {
  assert.deepEqual(bachelorTermOf([at('CSEN 1', 'Spring'), at('BACH 800', 'Winter')]), { academicYear: '2027/2028', season: 'Winter' });
  assert.equal(bachelorTermOf([at('CSEN 1', 'Spring')]), null);
});

test('the bachelor project itself does not count toward the 2 + 2', () => {
  const bachelorTerm = { academicYear: '2026/2027', season: 'Spring' };
  const remainingCourses = [course('BACH 800'), course('CSEN 1'), course('CSEN 2')];
  const assignments = ['BACH 800', 'CSEN 1', 'CSEN 2'].map((c) => at(c, 'Spring'));
  assert.deepEqual(checkBachelorTerm({ bachelorTerm, assignments, places: PLACES, remainingCourses }), []);
});

test('submitting needs eligibility by the bachelor semester', () => {
  const notEligible = { eligible: false, missingEnglish: [{ courseCode: 'RPW 401' }], incompleteCourses: [], failedCourses: [] };
  const [problem] = bachelorEligibilityProblems(notEligible, { academicYear: '2027/2028', season: 'Spring' });
  assert.equal(problem, 'Place RPW 401 in a term before the bachelor semester (Spring 2027/2028)');
  assert.deepEqual(bachelorEligibilityProblems({ eligible: true }, null), []);
});

test('the eligibility messages split courses to move earlier from courses still to place', () => {
  const bachelorTerm = { academicYear: '2027/2028', season: 'Winter' };
  const notEligible = {
    eligible: false,
    missingEnglish: [],
    incompleteCourses: [{ courseCode: 'CS 789' }, { courseCode: 'CSEN 601' }, { courseCode: 'MATH 501' }],
    failedCourses: [],
  };
  const assignments = [
    { courseCode: 'CS 789', academicYear: '2027/2028', season: 'Winter' },
    { courseCode: 'CSEN 601', academicYear: '2027/2028', season: 'Spring' },
  ];
  assert.deepEqual(bachelorEligibilityProblems(notEligible, bachelorTerm, assignments), [
    'Move CS 789 and CSEN 601 to a term before the bachelor semester (Winter 2027/2028)',
    'Place MATH 501 in a term before the bachelor semester (Winter 2027/2028)',
  ]);
});

test('scheduledBachelorProblems: the plan must place BACH 800 where the draft schedule has it', () => {
  const winter = { academicYear: '2027/2028', season: 'Winter' };
  const spring = { academicYear: '2027/2028', season: 'Spring' };
  const places = [winter, spring];
  assert.deepEqual(scheduledBachelorProblems({ scheduledTerm: null, bachelorTerm: null, places }), []);
  assert.deepEqual(scheduledBachelorProblems({ scheduledTerm: winter, bachelorTerm: winter, places }), []);
  assert.match(scheduledBachelorProblems({ scheduledTerm: winter, bachelorTerm: null, places })[0], /place it in Winter 2027\/2028/);
  assert.match(scheduledBachelorProblems({ scheduledTerm: winter, bachelorTerm: spring, places })[0], /must be Winter 2027\/2028, not Spring 2027\/2028/);
  // A scheduled term outside the plan (e.g. the running term) has nothing to match
  const running = { academicYear: '2026/2027', season: 'Winter' };
  assert.deepEqual(scheduledBachelorProblems({ scheduledTerm: running, bachelorTerm: null, places }), []);
});

test('shortList: a long course list is cut to the first 4 and a count', () => {
  assert.equal(shortList(['A']), 'A');
  assert.equal(shortList(['A', 'B', 'C']), 'A, B and C');
  assert.equal(shortList(['A', 'B', 'C', 'D', 'E', 'F']), 'A, B, C, D and 2 more');
});
