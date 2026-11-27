import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  listMandatoryCandidates,
  getMandatoryCourses,
  buildMandatorySelection,
  checkMandatorySelection,
  calcStandardAllowance,
  calcAllowance,
  canIncreaseAllowance,
  isEnglishCourse,
  isBachelorEligible,
  termAllowance,
  splitBachelorCourses,
  bachelorCourseProblems,
  bachelorLimitProblems,
  pickBachelorTerm,
  addBachelorProjectBlocker,
} from '../src/modules/advising/advising.rules.js';
import { evaluateEligibility } from '../src/modules/extra-hours/extra-hours.rules.js';

const attempt = (courseCode, grade, extra = {}) => ({
  courseCode,
  courseName: `${courseCode} name`,
  creditHours: 4,
  academicYear: '2024-2025',
  season: 'Winter',
  attempt: 'Regular',
  grade,
  ...extra,
});
const course = (code, recommendedSemester) => ({ code, name: `${code} name`, creditHours: 4, recommendedSemester });
const base = { failed: [], attemptedCodes: [], currentCodes: [], curriculum: [], currentSemester: 5 };

test('a failing grade is a failed candidate with its last attempt', () => {
  const [result] = listMandatoryCandidates({ ...base, failed: [attempt('PHYS101', 'F')], attemptedCodes: ['PHYS101'] });
  assert.equal(result.reason, 'failed');
  assert.equal(result.lastAttempt.grade, 'F');
});

test('FF (failed the final exam) is a failed candidate', () => {
  const [result] = listMandatoryCandidates({ ...base, failed: [attempt('MATH101', 'FF')], attemptedCodes: ['MATH101'] });
  assert.equal(result.reason, 'failed');
});

test('FA (failed due to absence) is unattended', () => {
  const [result] = listMandatoryCandidates({ ...base, failed: [attempt('DMET501', 'FA')], attemptedCodes: ['DMET501'] });
  assert.equal(result.reason, 'unattended');
});

test('a failed course registered this term is not listed', () => {
  const result = listMandatoryCandidates({
    ...base,
    failed: [attempt('PHYS101', 'F')],
    attemptedCodes: ['PHYS101'],
    currentCodes: ['PHYS101'],
  });
  assert.deepEqual(result, []);
});

test('a never-taken course from an earlier semester is unattended with no attempt', () => {
  const [result] = listMandatoryCandidates({ ...base, curriculum: [course('CSEN301', 3)] });
  assert.equal(result.reason, 'unattended');
  assert.equal(result.lastAttempt, null);
});

test('a course with no recommended semester (null) is never an earlier course', () => {
  const result = listMandatoryCandidates({ ...base, curriculum: [course('GERM101', null)] });
  assert.deepEqual(result, []);
});

test('a never-taken elective is not mandatory', () => {
  const result = listMandatoryCandidates({ ...base, curriculum: [{ ...course('CSEN301', 3), courseType: 'elective' }] });
  assert.deepEqual(result, []);
});

test('courses for the current or a later semester are not mandatory yet', () => {
  const result = listMandatoryCandidates({ ...base, curriculum: [course('CSEN501', 5), course('CSEN701', 7)] });
  assert.deepEqual(result, []);
});

test('an attempted or currently registered curriculum course is not listed as never taken', () => {
  const result = listMandatoryCandidates({
    ...base,
    attemptedCodes: ['MATH101'],
    currentCodes: ['CSEN102'],
    curriculum: [course('MATH101', 1), course('CSEN102', 2)],
  });
  assert.deepEqual(result, []);
});

test('results are sorted by course code', () => {
  const result = listMandatoryCandidates({
    ...base,
    failed: [attempt('PHYS101', 'F')],
    attemptedCodes: ['PHYS101'],
    curriculum: [course('CSEN301', 3)],
  });
  assert.deepEqual(result.map((c) => c.courseCode), ['CSEN301', 'PHYS101']);
});

// --- Req 59: credit-hour allowance ------------------------------------------

test('standard allowance follows the semester bands', () => {
  const bySemester = [3, 4, 5, 6, 7, 8, 10].map((s) => [s, calcStandardAllowance(s)]);
  assert.deepEqual(bySemester, [[3, 34], [4, 34], [5, 30], [6, 30], [7, 28], [8, 24], [10, 24]]);
});

test('first-year and invalid semesters have no allowance', () => {
  for (const semester of [1, 2, 0, -1, 4.5, null, undefined, '5']) {
    assert.equal(calcStandardAllowance(semester), null, `semester ${semester}`);
    assert.equal(calcAllowance(semester, 'probation'), null, `semester ${semester}`);
  }
});

test('a student in good standing gets the standard allowance', () => {
  assert.equal(calcAllowance(4, 'good_standing'), 34);
  assert.equal(calcAllowance(7, 'good_standing'), 28);
});

test('probation removes 25% of the hours, rounding the result up', () => {
  const bySemester = [3, 5, 7, 8].map((s) => calcAllowance(s, 'probation'));
  assert.deepEqual(bySemester, [26, 23, 21, 18]);
});

test('only a probation student cannot receive an increase', () => {
  assert.equal(canIncreaseAllowance('probation'), false);
  assert.equal(canIncreaseAllowance('good_standing'), true);
});

// --- Req 59: bachelor-project eligibility -----------------------------------

test('English courses are recognised by their code', () => {
  for (const code of ['AS 102', 'CPS 402', 'RPW 401', 'SM 101', 'AS 202']) assert.ok(isEnglishCourse(code), code);
  for (const code of ['CSEN 102', 'DE 101', 'MATH 103', 'ASU 101']) assert.ok(!isEnglishCourse(code), code);
});

const bachelorCourse = (code, recommendedSemester = null) => ({
  code,
  name: `${code} name`,
  creditHours: 4,
  recommendedSemester,
});
const asCourse = (code) => ({ courseCode: code, courseName: `${code} name`, creditHours: 4 });
// Semester 1-6 core courses, a later course and the English courses
const CURRICULUM = [
  bachelorCourse('CSEN 102', 1),
  bachelorCourse('MATH 103', 1),
  bachelorCourse('CSEN 301', 3),
  bachelorCourse('CSEN 501', 5),
  bachelorCourse('CSEN 601', 6),
  bachelorCourse('CSEN 701', 7),
  bachelorCourse('AS 102'),
  bachelorCourse('CPS 402'),
  bachelorCourse('RPW 401'),
  bachelorCourse('SM 101'),
];
const ALL_CODES = CURRICULUM.map((c) => c.code);
const without = (...codes) => ALL_CODES.filter((code) => !codes.includes(code));
const fail = (courseCode, grade = 'F') => ({ courseCode, grade });

test('a student who passed every semester 1-6 course and every English course is eligible', () => {
  assert.deepEqual(isBachelorEligible({ curriculum: CURRICULUM, passedCodes: without('CSEN 701'), failed: [] }), {
    eligible: true,
    failedCourses: [],
    incompleteCourses: [],
    missingEnglish: [],
  });
});

test('one or two failed semester 1-6 courses still allow the bachelor project', () => {
  const one = isBachelorEligible({ curriculum: CURRICULUM, passedCodes: without('CSEN 301'), failed: [fail('CSEN 301')] });
  assert.equal(one.eligible, true);
  assert.deepEqual(one.failedCourses, [asCourse('CSEN 301')]);

  const two = isBachelorEligible({
    curriculum: CURRICULUM,
    passedCodes: without('CSEN 301', 'CSEN 501'),
    failed: [fail('CSEN 301'), fail('CSEN 501', 'FF')],
  });
  assert.equal(two.eligible, true);
});

test('three failed semester 1-6 courses make the student ineligible', () => {
  const result = isBachelorEligible({
    curriculum: CURRICULUM,
    passedCodes: without('CSEN 102', 'CSEN 301', 'CSEN 501'),
    failed: [fail('CSEN 102'), fail('CSEN 301'), fail('CSEN 501')],
  });
  assert.equal(result.eligible, false);
  assert.equal(result.failedCourses.length, 3);
});

test('an absence (FA) blocks eligibility instead of counting as a failed course', () => {
  const result = isBachelorEligible({ curriculum: CURRICULUM, passedCodes: without('CSEN 501'), failed: [fail('CSEN 501', 'FA')] });
  assert.equal(result.eligible, false);
  assert.deepEqual(result.failedCourses, []);
  assert.deepEqual(result.incompleteCourses, [asCourse('CSEN 501')]);
});

test('a semester 1-6 course never taken blocks eligibility', () => {
  const result = isBachelorEligible({ curriculum: CURRICULUM, passedCodes: without('CSEN 601'), failed: [] });
  assert.equal(result.eligible, false);
  assert.deepEqual(result.incompleteCourses, [asCourse('CSEN 601')]);
});

test('courses after semester 6 do not affect eligibility', () => {
  const result = isBachelorEligible({ curriculum: CURRICULUM, passedCodes: without('CSEN 701'), failed: [fail('CSEN 701')] });
  assert.equal(result.eligible, true);
});

test('a missing English course blocks eligibility, even with only one failed course', () => {
  const result = isBachelorEligible({
    curriculum: CURRICULUM,
    passedCodes: without('CSEN 301', 'RPW 401'),
    failed: [fail('CSEN 301')],
  });
  assert.equal(result.eligible, false);
  assert.deepEqual(result.missingEnglish, [asCourse('RPW 401')]);
});

test('an English course with a recommended semester is only listed as English', () => {
  const curriculum = [bachelorCourse('CSEN 102', 1), bachelorCourse('AS 102', 2)];
  const result = isBachelorEligible({ curriculum, passedCodes: ['CSEN 102'], failed: [fail('AS 102')] });
  assert.deepEqual(result, {
    eligible: false,
    failedCourses: [],
    incompleteCourses: [],
    missingEnglish: [asCourse('AS 102')],
  });
});

// --- Req 69: the mandatory list after approved removals ---------------------

const mandatory = (courseCode) => ({ courseCode, courseName: `${courseCode} name`, creditHours: 4, reason: 'failed' });

test('approved removals leave the mandatory list', () => {
  const candidates = [mandatory('CSEN 102'), mandatory('MATH 103'), mandatory('PHYS 101')];
  assert.deepEqual(
    getMandatoryCourses({ candidates, approvedRemovalCodes: ['MATH 103'] }).map((c) => c.courseCode),
    ['CSEN 102', 'PHYS 101']
  );
});

test('with no approved removals, or ones for other courses, the list is unchanged', () => {
  const candidates = [mandatory('CSEN 102'), mandatory('PHYS 101')];
  assert.deepEqual(getMandatoryCourses({ candidates }), candidates);
  assert.deepEqual(getMandatoryCourses({ candidates, approvedRemovalCodes: ['DMET 501'] }), candidates);
  assert.deepEqual(getMandatoryCourses({ candidates: [], approvedRemovalCodes: ['CSEN 102'] }), []);
});

test('the candidates given are not changed', () => {
  const candidates = [mandatory('CSEN 102'), mandatory('PHYS 101')];
  const copy = structuredClone(candidates);
  getMandatoryCourses({ candidates, approvedRemovalCodes: ['CSEN 102'] });
  assert.deepEqual(candidates, copy);
});

// --- Req 63: selecting the mandatory courses for the draft ------------------

const offered = (offeringId) => [{ offeringId, eligibleGroups: [{ major: 'CSEN', semester: 5 }] }];
const MANDATORY = [mandatory('CSEN 102'), mandatory('MATH 103'), mandatory('PHYS 101')];
const OFFERINGS = { 'CSEN 102': offered('o1'), 'PHYS 101': offered('o3') };

test('only mandatory courses offered in the term, or already in the draft, can be selected', () => {
  const items = buildMandatorySelection({
    mandatory: MANDATORY,
    offeringsByCode: { 'CSEN 102': offered('o1') },
    draftCourses: [{ courseCode: 'PHYS 101', mandatory: true }],
  });
  assert.deepEqual(items.map((i) => [i.courseCode, i.inDraft, i.offerings.length]), [
    ['CSEN 102', false, 1],
    ['PHYS 101', true, 0],
  ]);
});

const items = buildMandatorySelection({ mandatory: MANDATORY, offeringsByCode: OFFERINGS, draftCourses: [] });
const check = (overrides) =>
  checkMandatorySelection({
    editable: true,
    status: 'Draft',
    items,
    selection: [{ courseCode: 'CSEN 102', offeringId: 'o1' }],
    hours: { limit: 30, remaining: 30 },
    ...overrides,
  });

test('a valid selection that fits the hours is accepted', () => {
  assert.equal(check({}), null);
  assert.equal(check({ selection: [{ courseCode: 'CSEN 102', offeringId: 'o1' }, { courseCode: 'PHYS 101', offeringId: 'o3' }], hours: { limit: 8, remaining: 8 } }), null);
  assert.equal(check({ hours: { limit: null, remaining: null } }), null);
});

test('a draft that is no longer editable refuses the selection', () => {
  assert.deepEqual(check({ editable: false, status: 'Processed' }), {
    status: 409,
    message: 'The schedule is Processed; mandatory courses can only be added while it is a Draft',
  });
});

test('a course twice, not offered, not mandatory or already in the draft is refused', () => {
  assert.equal(check({ selection: [{ courseCode: 'CSEN 102', offeringId: 'o1' }, { courseCode: 'CSEN 102', offeringId: 'o1' }] }).status, 400);
  assert.match(check({ selection: [{ courseCode: 'MATH 103', offeringId: 'o2' }] }).message, /not a mandatory course offered in this term/);
  assert.match(check({ selection: [{ courseCode: 'DMET 501', offeringId: 'o9' }] }).message, /not a mandatory course offered/);
  const inDraft = buildMandatorySelection({ mandatory: MANDATORY, offeringsByCode: OFFERINGS, draftCourses: [{ courseCode: 'CSEN 102' }] });
  assert.deepEqual(check({ items: inDraft }), { status: 409, message: 'CSEN 102 is already in the draft' });
});

test('an offering that is not one of the published offerings of the course is refused', () => {
  assert.match(check({ selection: [{ courseCode: 'CSEN 102', offeringId: 'o3' }] }).message, /Choose one of the published offerings of CSEN 102/);
});

test('mandatory courses that do not fit the hours left are refused, pointing to extra hours or a removal', () => {
  const both = [{ courseCode: 'CSEN 102', offeringId: 'o1' }, { courseCode: 'PHYS 101', offeringId: 'o3' }];
  const result = check({ selection: both, hours: { limit: 23, remaining: 6 } });
  assert.equal(result.status, 400);
  assert.match(result.message, /need 8 hours, but only 6 of the 23 allowed remain/);
  assert.match(result.message, /extra hours, or the removal of a mandatory course/);
  assert.match(check({ hours: { limit: 23, remaining: -2 } }).message, /only 0 of the 23/);
});

// --- Req 60: the bachelor project in the schedule -------------------------------

const project = { courseCode: 'BACH 800', creditHours: 2, courseType: 'core' };
const core = (code) => ({ courseCode: code, creditHours: 4, courseType: 'core' });
const huma = (code) => ({ courseCode: code, creditHours: 2, courseType: 'huma' });

test('the bachelor semester allows only the project hours; other terms keep the allowance', () => {
  assert.equal(termAllowance({ allowedHours: 24, draftCourses: [project, core('CSEN 1001')] }), 2);
  assert.equal(termAllowance({ allowedHours: 24, draftCourses: [core('CSEN 1001')] }), 24);
  assert.equal(termAllowance({ allowedHours: null, draftCourses: [] }), null);
});

test('the courses taken with the project are split into core, humanities and not allowed', () => {
  const split = splitBachelorCourses([project, core('CSEN 1001'), huma('DE 404'), huma('MNGT 601'), { courseCode: 'CSEN 905', courseType: 'elective' }]);
  assert.deepEqual(split.core.map((c) => c.courseCode), ['CSEN 1001']);
  assert.deepEqual(split.huma.map((c) => c.courseCode), ['DE 404', 'MNGT 601']);
  assert.deepEqual(split.notAllowed.map((c) => c.courseCode), ['CSEN 905']);
});

test('at most 2 core courses and 2 humanities, and nothing else, go with the project', () => {
  assert.deepEqual(bachelorCourseProblems([project, core('A 1'), core('A 2'), huma('DE 404'), huma('HUMA 1002')]), []);
  assert.match(bachelorCourseProblems([core('A 1'), core('A 2'), core('A 3')])[0], /At most 2 core courses.*not 3/);
  assert.match(bachelorCourseProblems([huma('DE 404'), huma('HUMA 1001'), huma('HUMA 1002')])[0], /At most 2 humanities.*not 3/);
  assert.match(bachelorCourseProblems([{ courseCode: 'CSEN 905', courseType: 'elective' }])[0], /Only core courses and humanities.*CSEN 905/);
});

test('a season means its earliest term that has not ended', () => {
  const t = (season, year, start, end) => ({ season, academicYear: year, startDate: start, endDate: end, registrationStartDate: start, registrationEndDate: start });
  const terms = [
    t('Winter', '2029/2030', '2029-09-20', '2030-01-30'),
    t('Winter', '2026/2027', '2026-09-20', '2027-01-30'),
    t('Winter', '2025/2026', '2025-09-20', '2026-01-30'),
    t('Spring', '2026/2027', '2027-02-10', '2027-06-30'),
  ];
  const now = new Date('2026-11-23');
  assert.equal(pickBachelorTerm(terms, 'Winter', now).academicYear, '2026/2027');
  assert.equal(pickBachelorTerm(terms, 'Spring', now).academicYear, '2026/2027');
  assert.equal(pickBachelorTerm(terms, 'Summer Round 1', now), null);
});

test('the project is added only for an eligible student, in a Winter or Spring draft that can change', () => {
  const ok = {
    season: 'Winter', eligibility: { eligible: true }, passedProject: false, bachelorTermName: null,
    term: { name: 'Winter 2026/2027' }, offered: true, draft: { status: 'Draft', editable: true, courses: [core('A 1')] },
  };
  assert.equal(addBachelorProjectBlocker(ok), null);
  assert.equal(addBachelorProjectBlocker({ ...ok, season: 'Summer Round 1' }).status, 400);
  assert.equal(addBachelorProjectBlocker({ ...ok, passedProject: true }).status, 409);
  assert.match(addBachelorProjectBlocker({ ...ok, eligibility: { eligible: false } }).message, /not eligible/);
  assert.match(addBachelorProjectBlocker({ ...ok, bachelorTermName: 'Spring 2026/2027' }).message, /already in the Spring 2026\/2027 schedule/);
  assert.equal(addBachelorProjectBlocker({ ...ok, term: null }).status, 404);
  assert.equal(addBachelorProjectBlocker({ ...ok, offered: false }).status, 404);
  assert.equal(addBachelorProjectBlocker({ ...ok, draft: null }), null); // the service creates the draft
  assert.equal(addBachelorProjectBlocker({ ...ok, draft: { ...ok.draft, status: 'Processed', editable: false } }).status, 409);
  const elective = { courseCode: 'CSEN 905', courseType: 'elective' };
  assert.match(addBachelorProjectBlocker({ ...ok, draft: { ...ok.draft, courses: [elective] } }).message, /Remove the other courses/);
});

test('in the bachelor semester extra hours skip the 3-hour cap but keep the 34-hour maximum (Team 2 rule)', () => {
  const snapshot = { academicStanding: 'good_standing', standardAllowance: 2, graduatingWithinYear: false };
  assert.equal(evaluateEligibility(snapshot, 12).eligible, false);
  assert.equal(evaluateEligibility({ ...snapshot, bachelorSemester: true }, 12).eligible, true);
  assert.equal(evaluateEligibility({ ...snapshot, bachelorSemester: true }, 33).eligible, false);
  assert.equal(evaluateEligibility({ ...snapshot, bachelorSemester: true, academicStanding: 'probation' }, 4).eligible, false);
});

test('the bachelor project is never a mandatory candidate: req 60 places it', () => {
  const result = listMandatoryCandidates({
    failed: [],
    attemptedCodes: [],
    currentCodes: [],
    curriculum: [
      { code: 'BACH 800', name: 'Bachelor Project', creditHours: 2, courseType: 'core', recommendedSemester: 8 },
      { code: 'CSEN 701', name: 'Embedded', creditHours: 5, courseType: 'core', recommendedSemester: 7 },
    ],
    currentSemester: 9,
  });
  assert.deepEqual(result.map((c) => c.courseCode), ['CSEN 701']);
});

// Req 60: the 2 core / 2 humanities limit counted over the whole bachelor semester, not per request
test('bachelorLimitProblems counts what is already taken with the project', () => {
  const core = (code) => ({ courseCode: code, courseType: 'core' });
  const huma = (code) => ({ courseCode: code, courseType: 'huma' });
  const taken = [core('CSEN 501'), core('CSEN 502')];
  // a third core course, even alone in its request, is over the limit
  assert.match(bachelorLimitProblems({ taken, adding: [core('CSEN 503')] })[0], /CSEN 501, CSEN 502 are already taken, so CSEN 503/);
  // humanities still fit
  assert.deepEqual(bachelorLimitProblems({ taken, adding: [huma('DE 404'), huma('HUMA 1001')] }), []);
  // a course already taken (requested, then added to the draft) counts once
  assert.deepEqual(bachelorLimitProblems({ taken, adding: [core('CSEN 502')] }), []);
  // nothing taken yet: the request alone is checked
  assert.match(bachelorLimitProblems({ adding: [core('A 1'), core('A 2'), core('A 3')] })[0], /not 3/);
  assert.match(bachelorLimitProblems({ adding: [{ courseCode: 'CSEN 905', courseType: 'elective' }] })[0], /not CSEN 905/);
});
