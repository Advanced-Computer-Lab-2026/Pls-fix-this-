import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listMandatoryCandidates } from '../src/modules/advising/advising.rules.js';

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
