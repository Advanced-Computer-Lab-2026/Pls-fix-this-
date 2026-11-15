import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  listMandatoryCandidates,
  getMandatoryCourses,
  calcStandardAllowance,
  calcAllowance,
  canIncreaseAllowance,
  isEnglishCourse,
  isBachelorEligible,
  isGraduatingWithinYear,
} from '../src/modules/advising/advising.rules.js';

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

// --- Graduating within one year (Shared Contracts, used by Team 2's req 83) ---

// A ten-semester programme with electives that have no recommended semester
const programme = [1, 2, 5, 8, 10, null].map((recommendedSemester) => ({ recommendedSemester }));

test('a student in the last two semesters of the programme graduates within one year', () => {
  for (const semester of [9, 10, 11]) assert.equal(isGraduatingWithinYear(semester, programme), true, `semester ${semester}`);
});

test('a student before the last two semesters does not', () => {
  for (const semester of [3, 7, 8]) assert.equal(isGraduatingWithinYear(semester, programme), false, `semester ${semester}`);
});

test('without any recommended semester nobody counts as graduating', () => {
  assert.equal(isGraduatingWithinYear(9, []), false);
  assert.equal(isGraduatingWithinYear(9, [{ recommendedSemester: null }]), false);
});
