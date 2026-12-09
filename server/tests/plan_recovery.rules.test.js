// Unit tests for the Living plan rules (plan recovery): what went off-plan, the options for each
// affected course, the recommended one and the projected path. No database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  choiceKey,
  driftNotifications,
  findIssues,
  issueHints,
  issueKey,
  nextPlace,
  optionExtras,
  picksOf,
  recoveryChoiceNotification,
  sameKeys,
  unreportedIssues,
  orderIssues,
  planRecovery,
  semesterOfStartedTerm,
  termKey,
} from '../src/modules/plan_recovery/plan_recovery.rules.js';
import { planHourTerms, planPlaces } from '../src/modules/graduation_plans/graduation_plans.rules.js';

const course = (code, extra = {}) => ({
  code,
  name: `${code} name`,
  creditHours: 4,
  courseType: 'core',
  offeringSeasons: ['Winter', 'Spring', 'Summer'],
  prerequisites: [],
  recommendedSemester: null,
  ...extra,
});

const CURRICULUM = [
  course('CSEN 601', { offeringSeasons: ['Spring', 'Summer'], recommendedSemester: 6 }),
  course('CSEN 602', { offeringSeasons: ['Spring', 'Summer'], recommendedSemester: 6 }),
  course('CSEN 701', { offeringSeasons: ['Winter', 'Summer'], recommendedSemester: 7 }),
  course('CSEN 702', { offeringSeasons: ['Winter', 'Summer'], recommendedSemester: 7, prerequisites: [{ code: 'CSEN 601' }] }),
  course('BACH 800', { offeringSeasons: ['Winter', 'Spring'], creditHours: 8, recommendedSemester: 8 }),
  course('HUMA 1001', { courseType: 'huma', offeringSeasons: ['Spring'], recommendedSemester: 10 }),
  course('CSEN 1001', { offeringSeasons: ['Spring', 'Summer'], recommendedSemester: 10 }),
  course('CSEN 901', { offeringSeasons: ['Winter', 'Summer'], recommendedSemester: 9 }),
];
const byCode = new Map(CURRICULUM.map((c) => [c.code, c]));
const planned = (...codes) => codes.map((code) => ({ courseCode: code, courseName: `${code} name`, creditHours: byCode.get(code).creditHours, courseType: byCode.get(code).courseType }));

// The accepted plan was made during Winter 2025/2026 (semester 5); it is now Winter 2026/2027 (7)
const PLAN_TERMS = [
  { academicYear: '2025/2026', season: 'Spring', courses: planned('CSEN 601', 'CSEN 602') },
  { academicYear: '2026/2027', season: 'Winter', courses: planned('CSEN 701', 'CSEN 702') },
  { academicYear: '2026/2027', season: 'Spring', courses: planned('BACH 800', 'HUMA 1001', 'CSEN 1001') },
  { academicYear: '2027/2028', season: 'Winter', courses: planned('CSEN 901') },
];
const CURRENT = { academicYear: '2026/2027', season: 'Winter' };
const PLACES = planPlaces({ current: CURRENT, currentSemester: 7 });
const HOUR_LIMITS = planHourTerms(PLACES).map((t) => ({ name: t.name, places: t.places, semester: t.semester, maxHours: 24 }));
const ALLOWANCE = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [7 + i, 24]));

const input = (overrides = {}) => ({
  planTerms: PLAN_TERMS,
  current: CURRENT,
  currentSemester: 7,
  places: PLACES,
  hourLimits: HOUR_LIMITS,
  allowanceBySemester: ALLOWANCE,
  curriculum: CURRICULUM,
  passedCodes: ['CSEN 602'],
  currentCodes: [],
  failedAttempts: [{ courseCode: 'CSEN 601', grade: 'F' }],
  ...overrides,
});

const optionsOf = (result, code) => result.issues.find((i) => i.courseCode === code).options;
const termOf = (result, name) => result.projected.terms.find((t) => t.name === name);

test('term helpers: date order, the next place and the semester of a started term', () => {
  assert.ok(termKey({ academicYear: '2026/2027', season: 'Summer Round 2' }) < termKey({ academicYear: '2027/2028', season: 'Winter' }));
  assert.deepEqual(nextPlace({ academicYear: '2026/2027', season: 'Summer Round 2' }), { academicYear: '2027/2028', season: 'Winter' });
  assert.equal(semesterOfStartedTerm({ academicYear: '2025/2026', season: 'Spring' }, CURRENT, 7), 6);
  assert.equal(semesterOfStartedTerm({ academicYear: '2025/2026', season: 'Summer Round 1' }, CURRENT, 7), 6);
  assert.equal(semesterOfStartedTerm(CURRENT, CURRENT, 7), 7);
});

test('a plan where everything went as planned is on track', () => {
  const result = planRecovery(input({ passedCodes: ['CSEN 601', 'CSEN 602'], failedAttempts: [] }));
  assert.equal(result.onTrack, true);
  assert.deepEqual(result.issues, []);
  assert.equal(result.projected.graduatesOnTime, true);
});

test('a failed course is reported, and the running-term course that needs it is blocked', () => {
  const { issues, outcomes } = findIssues({ ...input(), courses: byCode });
  assert.deepEqual(
    issues.map((i) => [i.courseCode, i.reason]),
    [['CSEN 601', 'failed'], ['CSEN 702', 'blocked']]
  );
  assert.equal(outcomes.get('CSEN 602'), 'passed');
  assert.equal(outcomes.get('CSEN 701'), 'planned'); // no schedule yet: taken to be in progress
  assert.deepEqual(orderIssues(issues.slice().reverse(), byCode).map((i) => i.courseCode), ['CSEN 601', 'CSEN 702']);
});

test('a planned course missing from the running term schedule is not taken', () => {
  const { issues } = findIssues({ ...input({ currentCodes: ['CSEN 701'] }), courses: byCode });
  assert.deepEqual(issues.map((i) => [i.courseCode, i.reason]), [['CSEN 601', 'failed'], ['CSEN 702', 'notTaken']]);
});

test('the failed course gets every kind of option; the on-time one that needs no extra hours is recommended', () => {
  const result = planRecovery(input());
  const options = optionsOf(result, 'CSEN 601');
  assert.deepEqual(
    options.map((o) => [o.kind, o.name]),
    [
      ['nextSemester', 'Spring 2027/2028'],
      ['summer', 'Summer Round 1 2026/2027'],
      ['withBachelor', 'Spring 2026/2027'],
      ['extraSemester', 'Spring 2028/2029'],
    ]
  );
  // With the bachelor would also be on time, but it counts as extra hours (paid): Summer is free
  assert.equal(options.find((o) => o.recommended).kind, 'summer');
  assert.equal(options.find((o) => o.kind === 'withBachelor').graduatesOnTime, true);
  assert.equal(options.find((o) => o.kind === 'extraSemester').graduatesOnTime, false);
  assert.match(result.issues[0].recommendation, /it needs no extra hours/);

  // The blocked course goes after it: the second Summer round
  const blocked = result.issues.find((i) => i.courseCode === 'CSEN 702');
  assert.equal(blocked.selected.name, 'Summer Round 2 2026/2027');
  assert.equal(result.projected.graduatesOnTime, true);
  assert.deepEqual(termOf(result, 'Summer Round 1 2026/2027').courses.map((c) => [c.courseCode, c.change]), [['CSEN 601', 'retake']]);
  assert.equal(result.projected.bachelor.eligible, true); // one failed semester 1-6 course is allowed

  // Taking it with the bachelor instead puts it in the bachelor semester: the term keeps the
  // accepted plan's order, and the course that moved in comes last
  const withBachelor = options.find((o) => o.kind === 'withBachelor');
  const picked = planRecovery(input(), [{ courseCode: 'CSEN 601', academicYear: withBachelor.academicYear, season: withBachelor.season }]);
  assert.deepEqual(termOf(picked, 'Spring 2026/2027').courses.map((c) => [c.courseCode, c.change]), [
    ['BACH 800', null],
    ['HUMA 1001', null],
    ['CSEN 1001', null],
    ['CSEN 601', 'retake'],
  ]);
});

test('a probation student is never recommended an option that needs extra hours', () => {
  const result = planRecovery(input({ academicStanding: 'probation' }));
  const options = result.issues[0].options;
  assert.ok(options.some((o) => o.kind === 'withBachelor'));
  assert.notEqual(options.find((o) => o.recommended).kind, 'withBachelor');
});

test('picking a later option moves the course that needs it after it', () => {
  const result = planRecovery(input(), [{ courseCode: 'CSEN 601', academicYear: '2027/2028', season: 'Spring' }]);
  const retake = result.issues.find((i) => i.courseCode === 'CSEN 601');
  assert.equal(retake.chosen, true);
  assert.equal(retake.selected.kind, 'nextSemester');
  const blocked = result.issues.find((i) => i.courseCode === 'CSEN 702');
  assert.ok(termKey(blocked.selected) > termKey({ academicYear: '2027/2028', season: 'Spring' }));
  assert.equal(result.projected.lastSemester, 10);
});

test('a later planned course that needs a moved course is pushed after it', () => {
  // CSEN 901 now needs CSEN 702; taking 702 in an extra semester pushes 901 after it
  const curriculum = CURRICULUM.map((c) => (c.code === 'CSEN 901' ? { ...c, prerequisites: [{ code: 'CSEN 702' }] } : c));
  const result = planRecovery(input({ curriculum }), [
    { courseCode: 'CSEN 601', academicYear: '2027/2028', season: 'Spring' },
  ]);
  const pushed = result.projected.terms.flatMap((t) => t.courses).find((c) => c.courseCode === 'CSEN 901');
  assert.equal(pushed.change, 'pushed');
  assert.equal(pushed.because, 'CSEN 702');
  assert.equal(pushed.from, 'Winter 2027/2028');
});

test('a choice that is not one of the options is reported and the recommended one is used', () => {
  const result = planRecovery(input(), [
    { courseCode: 'CSEN 601', academicYear: '2026/2027', season: 'Winter' },
    { courseCode: 'CSEN 999', academicYear: '2026/2027', season: 'Spring' },
  ]);
  assert.deepEqual(result.invalidChoices.sort(), ['CSEN 601', 'CSEN 999']);
  assert.equal(result.issues[0].selected.kind, 'summer');
  assert.equal(result.issues[0].selected.recommended, true);
});

test('a never-taken semester 1-6 course postpones the bachelor until after it', () => {
  const result = planRecovery(input({ failedAttempts: [] })); // CSEN 601 was dropped, not failed
  const issue = result.issues.find((i) => i.courseCode === 'CSEN 601');
  assert.equal(issue.reason, 'notTaken');
  // It must be done BEFORE the bachelor, so no option keeps the bachelor in Spring 2026/2027
  assert.ok(issue.options.every((o) => o.kind !== 'withBachelor' && o.bachelorEligible));
  assert.equal(result.projected.bachelor.eligible, true);
  assert.ok(termKey(result.projected.bachelor.term) > termKey(issue.selected));
  const bachelor = result.projected.terms.flatMap((t) => t.courses).find((c) => c.courseCode === 'BACH 800');
  assert.deepEqual([bachelor.change, bachelor.from, bachelor.because], ['pushed', 'Spring 2026/2027', 'CSEN 601']);
});

test('the original side keeps what happened to each planned course', () => {
  const result = planRecovery(input());
  const spring = result.original.terms.find((t) => t.name === 'Spring 2025/2026');
  assert.equal(spring.phase, 'ended');
  assert.equal(spring.semester, 6);
  assert.deepEqual(spring.courses.map((c) => [c.courseCode, c.outcome]), [['CSEN 601', 'failed'], ['CSEN 602', 'passed']]);
  assert.equal(result.original.terms.find((t) => t.name === 'Winter 2026/2027').courses.find((c) => c.courseCode === 'CSEN 702').outcome, 'blocked');
});

test('more than 2 failed semester 1-6 courses postpones the bachelor until enough are retaken', () => {
  const curriculum = [...CURRICULUM, course('CSEN 603', { offeringSeasons: ['Spring', 'Summer'], recommendedSemester: 6 })];
  byCode.set('CSEN 603', curriculum.at(-1));
  const planTerms = PLAN_TERMS.map((t, i) => (i === 0 ? { ...t, courses: [...t.courses, ...planned('CSEN 603')] } : t));
  const result = planRecovery(input({
    curriculum,
    planTerms,
    passedCodes: [],
    failedAttempts: ['CSEN 601', 'CSEN 602', 'CSEN 603'].map((courseCode) => ({ courseCode, grade: 'F' })),
  }));
  assert.equal(result.projected.bachelor.eligible, true);
  assert.notEqual(result.projected.bachelor.term.name, 'Spring 2026/2027');
  const bachelor = result.projected.terms.flatMap((t) => t.courses).find((c) => c.courseCode === 'BACH 800');
  assert.equal(bachelor.change, 'pushed');
});

test('a postponed bachelor semester keeps only 2 core courses and 2 humanities; the rest move on', () => {
  const curriculum = [
    ...CURRICULUM,
    ...['CSEN 903', 'CSEN 905', 'CSEN 907'].map((code) => course(code, { offeringSeasons: ['Winter', 'Spring'], recommendedSemester: 9 })),
  ];
  for (const c of curriculum) byCode.set(c.code, c);
  const planTerms = PLAN_TERMS.map((t) =>
    t.academicYear === '2027/2028' ? { ...t, courses: planned('CSEN 901', 'CSEN 903', 'CSEN 905', 'CSEN 907') } : t
  );
  const result = planRecovery(input({ curriculum, planTerms, failedAttempts: [] })); // CSEN 601 never taken
  const bachelorTerm = result.projected.terms.find((t) => t.isBachelor);
  assert.equal(bachelorTerm.name, 'Winter 2027/2028');
  assert.ok(bachelorTerm.courses.filter((c) => c.courseCode !== 'BACH 800').length <= 2);
  assert.ok(!result.projected.warnings.some((w) => w.includes('bachelor semester')));
  const moved = result.projected.terms.flatMap((t) => t.courses).filter((c) => c.because === 'BACH 800');
  assert.equal(moved.length, 2);
});

test('an elective pushed out of the postponed bachelor semester can be swapped for one that fits earlier', () => {
  const curriculum = [
    ...CURRICULUM,
    course('ELEC 1', { courseType: 'elective', offeringSeasons: ['Winter'] }),
    course('ELEC 2', { courseType: 'elective', offeringSeasons: ['Winter'] }),
    course('ELEC 3', { courseType: 'elective', offeringSeasons: ['Winter'] }),
    course('ELEC 7', { courseType: 'elective', offeringSeasons: ['Spring', 'Summer'] }),
    course('ELEC 8', { courseType: 'elective', offeringSeasons: ['Spring', 'Summer'] }),
    course('ELEC 9', { courseType: 'elective', offeringSeasons: ['Spring', 'Summer'] }),
  ];
  for (const c of curriculum) byCode.set(c.code, c);
  const planTerms = PLAN_TERMS.map((t) =>
    t.academicYear === '2027/2028' ? { ...t, courses: planned('CSEN 901', 'ELEC 1', 'ELEC 2', 'ELEC 3') } : t
  );
  const result = planRecovery(input({ curriculum, planTerms, failedAttempts: [] })); // CSEN 601 never taken
  // Swapping the Winter-only electives for Spring / Summer ones keeps the student on time
  assert.equal(result.issues[0].selected.kind, 'summer');
  assert.equal(result.projected.graduatesOnTime, true);
  const swapped = result.projected.terms.flatMap((t) => t.courses).filter((c) => c.change === 'swapped');
  assert.deepEqual(swapped.map((c) => c.replaces).sort(), ['ELEC 1', 'ELEC 2', 'ELEC 3']);
  assert.deepEqual(swapped.map((c) => c.courseCode).sort(), ['ELEC 7', 'ELEC 8', 'ELEC 9']);
});

// --- Notifications ---

const NADINE = { fullName: 'Nadine Sherif', studentId: '52-2001' };

test('only off-plan courses not reported before are news; a new reason for a course is news again', () => {
  const issues = [
    { courseCode: 'CSEN 601', reason: 'failed', grade: 'F' },
    { courseCode: 'CSEN 702', reason: 'notTaken' },
  ];
  assert.equal(issueKey(issues[0]), 'CSEN 601:failed');
  const fresh = unreportedIssues(issues, ['CSEN 601:failed', 'CSEN 702:blocked']);
  assert.deepEqual(fresh.map(issueKey), ['CSEN 702:notTaken']);
  assert.deepEqual(unreportedIssues(issues, issues.map(issueKey)), []);
});

test('sameKeys ignores order and tells added or removed keys apart', () => {
  assert.equal(sameKeys(['a', 'b'], ['b', 'a']), true);
  assert.equal(sameKeys(['a'], ['a', 'b']), false);
  assert.equal(sameKeys(['a', 'b'], ['a']), false);
  assert.equal(sameKeys([], []), true);
  assert.equal(choiceKey({ courseCode: 'CSEN 601', academicYear: '2026/2027', season: 'Spring' }), 'CSEN 601@Spring 2026/2027');
});

test('drift notifications name each new course, the outlook, and whether a path was chosen', () => {
  const fresh = [
    { courseCode: 'CSEN 601', reason: 'failed', grade: 'F' },
    { courseCode: 'CSEN 702', reason: 'blocked', because: 'CSEN 601' },
  ];
  const onTime = driftNotifications(NADINE, fresh, { graduatesOnTime: true, lastSemester: 10 }, false);
  assert.equal(onTime.student.title, 'Your graduation plan is off track');
  assert.match(onTime.student.message, /^CSEN 601 failed \(F\) and CSEN 702 is blocked \(it needs CSEN 601\)\./);
  assert.match(onTime.student.message, /still graduate on time/);
  assert.match(onTime.advisor.message, /^Nadine Sherif \(52-2001\) is off their accepted graduation plan/);
  assert.match(onTime.advisor.message, /have not chosen a recovery path yet/);

  const late = driftNotifications(NADINE, [{ courseCode: 'CSEN 603', reason: 'notTaken' }], { graduatesOnTime: false, lastSemester: 11 }, true);
  assert.match(late.student.message, /CSEN 603 was not taken/);
  assert.match(late.student.message, /finish in semester 11, later than planned/);
  assert.match(late.advisor.message, /saved recovery path does not cover this yet/);
});

test('the choice notification says what was picked, against the recommendation, and if it is a change', () => {
  const option = (name, recommended) => ({ name, recommended });
  const issues = [
    { courseCode: 'CSEN 601', selected: option('Spring 2026/2027', true), options: [option('Spring 2026/2027', true), option('Summer Round 1 2026/2027', false)] },
    { courseCode: 'CSEN 702', selected: option('Winter 2027/2028', false), options: [option('Summer Round 2 2026/2027', true), option('Winter 2027/2028', false)] },
  ];
  const picks = picksOf(issues);
  assert.deepEqual(picks[1], { courseCode: 'CSEN 702', name: 'Winter 2027/2028', recommended: false, recommendedName: 'Summer Round 2 2026/2027' });

  const first = recoveryChoiceNotification(NADINE, picks, { graduatesOnTime: true, lastSemester: 10 }, false);
  assert.equal(first.title, 'A student chose a recovery path');
  assert.match(first.message, /CSEN 601 → Spring 2026\/2027 \(recommended\); CSEN 702 → Winter 2027\/2028 \(recommended: Summer Round 2 2026\/2027\)/);
  assert.match(first.message, /1 of 2 picks differ from the recommendation\. They still graduate on time\./);

  const change = recoveryChoiceNotification(NADINE, picks.slice(0, 1), { graduatesOnTime: false, lastSemester: 11 }, true);
  assert.equal(change.title, 'A student changed their recovery path');
  assert.match(change.message, /Nadine Sherif \(52-2001\) changed how/);
  assert.match(change.message, /Every pick follows the recommendation\. They now finish in semester 11\./);
});

// --- Plain-language help ---

test('an affected course says which planned courses need it, and the recommendation mentions them', () => {
  const result = planRecovery(input());
  const retake = result.issues.find((i) => i.courseCode === 'CSEN 601');
  assert.deepEqual(retake.neededBy, [{ courseCode: 'CSEN 702', term: 'Winter 2026/2027' }]);
  assert.deepEqual(result.prerequisites, { 'CSEN 702': ['CSEN 601'] });
  // Every option keeps the issue fields the page needs
  for (const option of retake.options) {
    assert.ok(Array.isArray(option.hints));
    assert.ok('extraHours' in option);
  }
});

test('a course with the bachelor is extra hours at req 83 prices; probation students are warned', () => {
  const bachelor = { kind: 'withBachelor', warnings: [] };
  const retake = optionExtras({ reason: 'failed', creditHours: 4 }, bachelor, { academicStanding: 'good' });
  assert.deepEqual(retake.extraHours, { hours: 4, fee: 4000, price: 1000 });
  assert.match(retake.hints[0], /count as extra hours, which your Advisor has to approve/);
  const fresh = optionExtras({ reason: 'notTaken', creditHours: 4 }, bachelor, { academicStanding: 'good' });
  assert.equal(fresh.extraHours.fee, 3200);
  const probation = optionExtras({ reason: 'failed', creditHours: 4 }, bachelor, { academicStanding: 'probation' });
  assert.match(probation.hints[0], /students on probation can't get extra hours/);

  const over = optionExtras({ reason: 'failed', creditHours: 4 }, { kind: 'nextSemester', warnings: ['Spring 2027/2028 would have 28 credit hours, 4 more than its limit of 24. Your Advisor would need to approve the extra hours.'] }, {});
  assert.equal(over.extraHours, null);
  assert.match(over.hints[0], /over your credit-hour limit/);
  assert.deepEqual(optionExtras({ reason: 'failed', creditHours: 4 }, { kind: 'summer', warnings: [] }, {}), { extraHours: null, hints: [] });
  assert.match(optionExtras({ reason: 'failed', creditHours: 4 }, { kind: 'extraSemester', warnings: [] }, {}).hints[0], /adds a semester/);
});

test('an exit exam is suggested only for a single failed course that no option keeps on time', () => {
  const late = [{ graduatesOnTime: false }];
  assert.equal(issueHints({ reason: 'failed' }, late, { failedCount: 1 }).length, 1);
  assert.equal(issueHints({ reason: 'failed' }, late, { failedCount: 2 }).length, 0);
  assert.equal(issueHints({ reason: 'notTaken' }, late, { failedCount: 1 }).length, 0);
  assert.equal(issueHints({ reason: 'failed' }, [{ graduatesOnTime: true }], { failedCount: 1 }).length, 0);
  assert.equal(issueHints({ reason: 'failed', whatIf: true }, late, { failedCount: 1 }).length, 0);
});

test('what if: a running-term course assumed failed is retaken after the running term', () => {
  const result = planRecovery(input({
    passedCodes: ['CSEN 601', 'CSEN 602'],
    failedAttempts: [{ courseCode: 'CSEN 701', grade: 'F' }],
    assumeFailed: ['CSEN 701'],
  }));
  const issue = result.issues.find((i) => i.courseCode === 'CSEN 701');
  assert.equal(issue.reason, 'failed');
  assert.equal(issue.whatIf, true);
  assert.ok(issue.options.every((o) => termKey(o) > termKey(CURRENT)));
  assert.equal(result.original.terms.find((t) => t.name === 'Winter 2026/2027').courses.find((c) => c.courseCode === 'CSEN 701').outcome, 'failed');
});

