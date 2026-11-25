// Unit tests for one course offered to several semesters at once (no database).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { checkSemesterParts, findPartClashes, describePart } from '../src/modules/courseOfferings/courseOfferings.rules.js';

const slot = (type, groupNumber, extra = {}) => ({ type, groupNumber, day: 'Sat', startTime: '08:15', endTime: '09:45', room: 'R1', ...extra });
const DMET5 = [{ major: 'DMET', semester: 5 }];
const CSEN7 = [{ major: 'CSEN', semester: 7 }];
const BOTH7 = [{ major: 'CSEN', semester: 7 }, { major: 'DMET', semester: 7 }];

describe('describePart: a part named after its study group', () => {
  it('names the majors and the semester', () => {
    assert.equal(describePart(DMET5), 'DMET semester 5');
    assert.equal(describePart(BOTH7), 'CSEN + DMET semester 7');
  });
});

describe('checkSemesterParts: one part per semester', () => {
  it('accepts DMET semester 5 and CSEN + DMET semester 7', () => {
    assert.deepEqual(checkSemesterParts([{ eligibleGroups: DMET5 }, { eligibleGroups: BOTH7 }]), []);
  });

  it('needs at least two semesters', () => {
    assert.match(checkSemesterParts([{ eligibleGroups: DMET5 }])[0], /at least two semesters/);
  });

  it('refuses a part that mixes semesters', () => {
    const problems = checkSemesterParts([{ eligibleGroups: [...DMET5, ...CSEN7] }, { eligibleGroups: BOTH7 }]);
    assert.match(problems.join(' | '), /Part 1 \(DMET \+ CSEN semester 5, 7\) mixes semesters/);
  });

  it('refuses two parts for the same semester', () => {
    const problems = checkSemesterParts([{ eligibleGroups: CSEN7 }, { eligibleGroups: [{ major: 'DMET', semester: 7 }] }]);
    assert.match(problems[0], /Parts 1 and 2 are both for semester 7/);
  });
});

describe('findPartClashes: the parts share rooms and instructors', () => {
  it('finds the same room used by two semesters at the same time', () => {
    const problems = findPartClashes([
      { eligibleGroups: DMET5, slots: [slot('Lecture', 1, { room: 'H18' })] },
      { eligibleGroups: CSEN7, slots: [slot('Lecture', 2, { room: 'H18' })] },
    ]);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /^DMET semester 5: Lecture 1 .* clashes with Lecture 2 .*same room H18 \(CSEN semester 7\)$/);
  });

  it('allows the semesters at the same time in different rooms with different instructors', () => {
    const problems = findPartClashes([
      { eligibleGroups: DMET5, slots: [slot('Lecture', 1, { room: 'H18', instructor: 'a' })] },
      { eligibleGroups: CSEN7, slots: [slot('Lecture', 1, { room: 'H17', instructor: 'b' })] },
    ]);
    assert.deepEqual(problems, []);
  });
});
