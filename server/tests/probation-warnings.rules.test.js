// Unit tests for the probation-warning rules (req 118). No database.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  semesterStandings, currentProbationStreak, warningDue, probationWarningEmail, isProbationGpa,
} from '../src/modules/probation-warnings/probation-warnings.rules.js';

// A 4-hour course graded in one term (D = 4.0, D+ = 3.7, C = 3.0, B = 2.0 on the GUC scale)
const take = (code, grade, season, academicYear, attempt = 'Regular') =>
  ({ courseCode: code, creditHours: 4, grade, season, academicYear, attempt });

const names = (standings) => standings.map((s) => [s.name, s.gpa, s.probation]);

describe('isProbationGpa', () => {
  it('is probation from 3.70 upwards (the GUC scale is reversed: higher is worse)', () => {
    assert.equal(isProbationGpa(3.7), true);
    assert.equal(isProbationGpa(4.2), true);
    assert.equal(isProbationGpa(3.69), false);
    assert.equal(isProbationGpa(null), false);
  });
});

describe('semesterStandings', () => {
  it('works out the cumulative GPA at the end of each Winter and Spring semester', () => {
    const entries = [
      take('A 1', 'D', 'Winter', '2024/2025'),
      take('A 2', 'D+', 'Spring', '2024/2025'),
      take('A 3', 'B', 'Winter', '2025/2026'),
    ];
    assert.deepEqual(names(semesterStandings(entries)), [
      ['Winter 2024/2025', 4, true],
      ['Spring 2024/2025', 3.85, true],
      ['Winter 2025/2026', 3.23, false],
    ]);
  });

  it('counts the latest attempt of a course, including a makeup in the same semester', () => {
    const entries = [
      take('A 1', 'F', 'Winter', '2024/2025'),
      take('A 1', 'B', 'Winter', '2024/2025', 'First Makeup'),
    ];
    assert.deepEqual(names(semesterStandings(entries)), [['Winter 2024/2025', 2, false]]);
  });

  it('counts summer grades in the next semester; summer itself is not a semester', () => {
    const entries = [
      take('A 1', 'D', 'Spring', '2024/2025'),
      take('A 2', 'A', 'Summer Round 1', '2024/2025'),
      take('A 3', 'D', 'Winter', '2025/2026'),
    ];
    // Spring: 4.0. Winter 2025/2026: (4.0 + 1.0 + 4.0) / 3 = 3.0
    assert.deepEqual(names(semesterStandings(entries)), [
      ['Spring 2024/2025', 4, true],
      ['Winter 2025/2026', 3, false],
    ]);
  });

  it('is empty without grades', () => {
    assert.deepEqual(semesterStandings([]), []);
  });
});

describe('currentProbationStreak and warningDue (req 118)', () => {
  const standing = (name, probation) => ({ name, probation, gpa: probation ? 3.9 : 2.5 });
  const twoInARow = [standing('Winter 2024/2025', false), standing('Spring 2024/2025', true), standing('Winter 2025/2026', true)];

  it('finds the probation semesters at the end, in a row', () => {
    assert.deepEqual(currentProbationStreak(twoInARow).map((s) => s.name), ['Spring 2024/2025', 'Winter 2025/2026']);
    assert.deepEqual(currentProbationStreak([...twoInARow, standing('Spring 2025/2026', false)]), []);
  });

  it('warns after the second probation semester in a row', () => {
    assert.deepEqual(warningDue(twoInARow), {
      streakStart: 'Spring 2024/2025',
      semester: 'Winter 2025/2026',
      semesters: ['Spring 2024/2025', 'Winter 2025/2026'],
      gpa: 3.9,
    });
  });

  it('does not warn after one probation semester, or once the student left probation', () => {
    assert.equal(warningDue([standing('Winter 2024/2025', false), standing('Spring 2024/2025', true)]), null);
    assert.equal(warningDue([...twoInARow, standing('Spring 2025/2026', false)]), null);
    assert.equal(warningDue([]), null);
  });

  it('warns once per streak, and again for a new streak', () => {
    assert.equal(warningDue(twoInARow, ['Spring 2024/2025']), null);
    // Still on probation a third semester: same streak, no second email
    assert.equal(warningDue([...twoInARow, standing('Spring 2025/2026', true)], ['Spring 2024/2025']), null);
    // Left probation, then two more probation semesters: a new streak
    const again = [...twoInARow, standing('Spring 2025/2026', false), standing('Winter 2026/2027', true), standing('Spring 2026/2027', true)];
    assert.equal(warningDue(again, ['Spring 2024/2025']).streakStart, 'Winter 2026/2027');
  });
});

describe('probationWarningEmail', () => {
  const email = probationWarningEmail({ fullName: 'Omar <Ali>', semesters: ['Spring 2024/2025', 'Winter 2025/2026'], gpa: 3.9 });

  it('names the semesters and the GPA, and warns about termination', () => {
    assert.equal(email.subject, 'Academic probation warning: two consecutive semesters');
    assert.match(email.text, /^Dear Omar <Ali>,/);
    assert.match(email.text, /2 consecutive semesters \(Spring 2024\/2025 and Winter 2025\/2026\)/);
    assert.match(email.text, /cumulative GPA is 3\.90/);
    assert.match(email.text, /If you do not leave probation in the following semester, you may be exposed to termination from the university\./);
  });

  it('escapes the name in the HTML', () => {
    assert.match(email.html, /Dear Omar &lt;Ali&gt;,/);
    assert.doesNotMatch(email.html, /<Ali>/);
  });
});
