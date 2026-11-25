// Unit tests for the exit-exam rules (reqs 108, 109). No database.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  remainingFailedCourses, exitExamRefusal, buildDecisionNotification, courseMatch, reasonLabel, REASON_CODES, exitExamBlockers,
} from '../src/modules/exit-exams/exit-exams.rules.js';

const failed = (...codes) => codes.map((courseCode) => ({ courseCode, grade: 'F' }));

describe('remainingFailedCourses', () => {
  it('leaves out failed courses the student is taking again this term', () => {
    assert.deepEqual(remainingFailedCourses(failed('CSEN 401', 'MATH 203'), ['MATH 203']).map((e) => e.courseCode), ['CSEN 401']);
    assert.deepEqual(remainingFailedCourses(failed('CSEN 401'), []).length, 1);
    assert.deepEqual(remainingFailedCourses([], ['CSEN 401']), []);
  });
});

describe('exitExamRefusal (req 108)', () => {
  it('allows exactly one remaining failed course, and only that course', () => {
    assert.equal(exitExamRefusal(failed('CSEN 401'), 'CSEN 401'), null);
  });

  it('refuses no failed course, several, or a different course', () => {
    assert.equal(exitExamRefusal([], 'CSEN 401'), 'The student has no remaining failed course');
    assert.equal(
      exitExamRefusal(failed('CSEN 401', 'CSEN 501'), 'CSEN 401'),
      'An exit exam is only possible when exactly one failed course remains; the student has 2 (CSEN 401, CSEN 501)'
    );
    assert.equal(exitExamRefusal(failed('CSEN 401'), 'MATH 203'), "MATH 203 is not the student's remaining failed course (CSEN 401 is)");
  });
});

describe('buildDecisionNotification (req 109)', () => {
  it('says what approval and rejection mean for the graduation plan', () => {
    const approved = buildDecisionNotification('Approved', 'CSEN 401', 'OK');
    assert.equal(approved.title, 'Exit-exam request approved');
    assert.match(approved.message, /CSEN 401.*represent the course by an exit exam.*Note: OK/);
    const rejected = buildDecisionNotification('Rejected', 'CSEN 401', 'Offered in Spring');
    assert.equal(rejected.title, 'Exit-exam request rejected');
    assert.match(rejected.message, /must be placed in a valid term.*Note: Offered in Spring/);
  });
});

describe('courseMatch (hasApprovedExitExam)', () => {
  it('matches by id when given an id, otherwise by course code', () => {
    assert.deepEqual(courseMatch('6af4fb97fbad51608c318d1e'), { course: '6af4fb97fbad51608c318d1e' });
    assert.deepEqual(courseMatch(' CSEN 401 '), { courseCode: 'CSEN 401' });
  });
});

describe('reasons', () => {
  it('has a readable label for every reason', () => {
    assert.deepEqual(REASON_CODES, ['not_offered', 'no_valid_placement', 'other']);
    for (const code of REASON_CODES) assert.notEqual(reasonLabel(code), code);
  });
});

describe('exitExamBlockers (req 108, before the Advisor fills the form in)', () => {
  const one = [{ courseCode: 'CSEN 401' }];
  const rules = (facts) => exitExamBlockers({ hasPending: false, ...facts }).map((b) => b.rule);

  it('has nothing to say with exactly one remaining failed course and nothing pending', () => {
    assert.deepEqual(exitExamBlockers({ remainingFailed: one, hasPending: false }), []);
  });

  it('names each reason no exit exam can be requested', () => {
    assert.deepEqual(rules({ remainingFailed: [] }), ['noFailedCourse']);
    assert.deepEqual(rules({ remainingFailed: [...one, { courseCode: 'MATH 203' }] }), ['oneFailedCourse']);
    assert.deepEqual(rules({ remainingFailed: one, approvedCodes: ['CSEN 401'] }), ['alreadyApproved']);
    assert.deepEqual(rules({ remainingFailed: one, hasPending: true }), ['pendingRequest']);
    assert.match(exitExamBlockers({ remainingFailed: [...one, { courseCode: 'MATH 203' }], hasPending: false })[0].title, /2 remaining failed courses \(CSEN 401, MATH 203\)/);
  });
});
