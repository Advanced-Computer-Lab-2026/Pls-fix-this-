import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canRequestRemoval,
  checkRemovalReason,
  evaluateRemovalReasons,
  isRestrictedPairCourse,
} from '../src/modules/mandatory-removals/mandatory-removals.rules.js';

const candidate = (courseCode, lastAttempt) => ({ courseCode, lastAttempt });
const attempt = (grade, kind = 'Regular') => ({ attempt: kind, grade });
const check = (overrides) =>
  checkRemovalReason({
    reason: 'first_makeup',
    course: candidate('PHYS 101', attempt('F')),
    failedCount: 1,
    completedHours: 100,
    pairedCourseCode: undefined,
    pairedCourse: null,
    ...overrides,
  });

// --- Who may file ------------------------------------------------------------

test('only the assigned advisor may request a removal', () => {
  const student = { advisorId: { _id: 'a1', fullName: 'Hoda' } };
  assert.equal(canRequestRemoval({ id: 'a1', role: 'advisor' }, student), true);
  assert.equal(canRequestRemoval({ id: 'a1', role: 'advisor' }, { advisorId: 'a1' }), true);
  assert.equal(canRequestRemoval({ id: 'a2', role: 'advisor' }, student), false);
  assert.equal(canRequestRemoval({ id: 'a1', role: 'coordinator' }, student), false);
  assert.equal(canRequestRemoval({ id: 'a1', role: 'advisor' }, { advisorId: null }), false);
});

// --- First makeup ------------------------------------------------------------

test('a failed regular exam (F or FF) is eligible for a first makeup', () => {
  assert.equal(check({ course: candidate('PHYS 101', attempt('F')) }), null);
  assert.equal(check({ course: candidate('PHYS 101', attempt('FF')) }), null);
});

test('an absence, a failed makeup or a course never taken is not eligible for a first makeup', () => {
  for (const last of [attempt('FA'), attempt('F', 'First Makeup'), null]) {
    assert.match(check({ course: candidate('PHYS 101', last) }), /not eligible for a first makeup/);
  }
});

// --- Second makeup -----------------------------------------------------------

test('a failed first makeup is eligible for a second makeup with one or two failed courses', () => {
  const course = candidate('PHYS 101', attempt('F', 'First Makeup'));
  assert.equal(check({ reason: 'second_makeup', course, failedCount: 1 }), null);
  assert.equal(check({ reason: 'second_makeup', course, failedCount: 2 }), null);
});

test('three failed courses rule out a second makeup', () => {
  const course = candidate('PHYS 101', attempt('FF', 'First Makeup'));
  assert.match(check({ reason: 'second_makeup', course, failedCount: 3 }), /one or two failed courses \(this student has 3\)/);
});

test('a second makeup needs a failed first makeup, not a regular attempt or an absence', () => {
  for (const last of [attempt('F'), attempt('FA', 'First Makeup'), attempt('F', 'Second Makeup')]) {
    assert.match(
      check({ reason: 'second_makeup', course: candidate('PHYS 101', last) }),
      /not eligible for a second makeup/
    );
  }
});

// --- More than 157 hours -----------------------------------------------------

test('deferral needs more than 157 completed hours', () => {
  assert.equal(check({ reason: 'over_157_hours', completedHours: 158 }), null);
  assert.match(check({ reason: 'over_157_hours', completedHours: 157 }), /more than 157 completed hours \(this student has 157\)/);
});

// --- Restricted pairs --------------------------------------------------------

test('CS, Math and Physics courses can form a restricted pair', () => {
  for (const code of ['CSEN 102', 'CSIS 402', 'MATH 103', 'PHYS 101', 'PHYSp 301', 'PHYSt 301']) {
    assert.ok(isRestrictedPairCourse(code), code);
  }
  for (const code of ['DMET 501', 'ELCT 201', 'AS 102', 'COMM 401']) assert.ok(!isRestrictedPairCourse(code), code);
});

test('a restricted pair with a course still to take is accepted', () => {
  const result = check({
    reason: 'restricted_pair',
    course: candidate('CSEN 301', null),
    pairedCourseCode: 'MATH 301',
    pairedCourse: { code: 'MATH 301' },
  });
  assert.equal(result, null);
});

test('a restricted pair is refused without a paired course, with itself, or outside CS, Math and Physics', () => {
  const course = candidate('CSEN 301', null);
  assert.match(check({ reason: 'restricted_pair', course }), /Choose the course/);
  assert.match(
    check({ reason: 'restricted_pair', course, pairedCourseCode: 'CSEN 301', pairedCourse: { code: 'CSEN 301' } }),
    /different course/
  );
  assert.match(
    check({ reason: 'restricted_pair', course, pairedCourseCode: 'DMET 501', pairedCourse: { code: 'DMET 501' } }),
    /only between CS, Math or Physics/
  );
  assert.match(
    check({ reason: 'restricted_pair', course: candidate('DMET 501', null), pairedCourseCode: 'CSEN 301', pairedCourse: {} }),
    /only between CS, Math or Physics/
  );
});

test('a restricted pair is refused when the paired course is already passed or not in the programme', () => {
  const result = check({
    reason: 'restricted_pair',
    course: candidate('CSEN 301', null),
    pairedCourseCode: 'MATH 103',
    pairedCourse: null,
  });
  assert.match(result, /MATH 103 is not a course this student still has to take/);
});

// --- Req 64: which reasons apply, shown in the request form ------------------------------------

test('evaluateRemovalReasons marks each reason applicable or not, with why', () => {
  const course = { courseCode: 'CSEN 401', lastAttempt: { attempt: 'Regular', grade: 'F' } };
  const remainingCourses = [
    { code: 'CSEN 401', name: 'Course' },
    { code: 'MATH 401', name: 'Maths' },
    { code: 'DMET 501', name: 'Media' },
  ];
  const result = evaluateRemovalReasons({ course, failedCount: 1, completedHours: 120, remainingCourses });
  assert.deepEqual(
    result.map((r) => [r.reason, r.applicable]),
    [
      ['first_makeup', true],
      ['second_makeup', false],
      ['over_157_hours', false],
      ['restricted_pair', true],
    ]
  );
  assert.match(result[2].why, /more than 157 completed hours/);
  assert.deepEqual(result[3].pairOptions, [{ courseCode: 'MATH 401', courseName: 'Maths' }]);
});

test('a non CS/Math/Physics course cannot use a restricted pair', () => {
  const course = { courseCode: 'DMET 501', lastAttempt: null };
  const [, , , pair] = evaluateRemovalReasons({ course, failedCount: 0, completedHours: 0, remainingCourses: [] });
  assert.equal(pair.applicable, false);
  assert.match(pair.why, /not a CS, Math or Physics course/);
});
