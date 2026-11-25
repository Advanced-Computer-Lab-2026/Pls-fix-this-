// Unit tests for the transcript rules (req 55): every season's regular results, then the first- and
// second-makeup results, with the makeup grade counting in place of the earlier attempt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildYearTranscript } from '../src/modules/academic-records/academic-records.rules.js';

const entry = (courseCode, academicYear, season, grade, attempt = 'Regular', creditHours = 4) => ({
  courseCode,
  courseName: courseCode,
  creditHours,
  academicYear,
  season,
  attempt,
  grade,
});

// One year with every kind of result: Winter, Spring, both summer rounds, a course passed in the
// first makeup and one failed again in the first makeup and passed in the second
const ENTRIES = [
  entry('MATH 101', '2024/2025', 'Winter', 'A'),
  entry('PHYS 101', '2024/2025', 'Winter', 'F'),
  entry('CSEN 102', '2024/2025', 'Spring', 'F'),
  entry('GERM 101', '2024/2025', 'Summer Round 1', 'B'),
  entry('ENGL 101', '2024/2025', 'Summer Round 2', 'C'),
  entry('PHYS 101', '2024/2025', 'Winter', 'C', 'First Makeup'),
  entry('CSEN 102', '2024/2025', 'Spring', 'F', 'First Makeup'),
  entry('CSEN 102', '2024/2025', 'Spring', 'B', 'Second Makeup'),
  // An earlier year, only in the cumulative figures
  entry('DMET 101', '2023/2024', 'Winter', 'A'),
];

test('the transcript lists every season, then the first and second makeups', () => {
  const t = buildYearTranscript(ENTRIES, '2024/2025');
  assert.deepEqual(
    t.sections.map((s) => [s.title, s.courses.map((c) => `${c.courseCode} ${c.season} ${c.grade}`)]),
    [
      ['Winter', ['MATH 101 Winter A', 'PHYS 101 Winter F']],
      ['Spring', ['CSEN 102 Spring F']],
      ['Summer Round 1', ['GERM 101 Summer Round 1 B']],
      ['Summer Round 2', ['ENGL 101 Summer Round 2 C']],
      ['First Makeup', ['PHYS 101 Winter C', 'CSEN 102 Spring F']],
      ['Second Makeup', ['CSEN 102 Spring B']],
    ]
  );
});

test('a makeup grade replaces the earlier attempt in the year and cumulative figures', () => {
  const t = buildYearTranscript(ENTRIES, '2024/2025');
  // Counted: MATH A (1.0), PHYS C (3.0, first makeup), CSEN B (2.0, second makeup), GERM B (2.0), ENGL C (3.0)
  assert.equal(t.yearGpa, 2.2);
  // Plus DMET 101 A (1.0) from 2023/2024; every counted course passed: 6 x 4 hours
  assert.equal(t.cumulativeGpa, 2);
  assert.equal(t.cumulativeCompletedHours, 24);
  // Each makeup section has its own GPA, from its own results
  const byTitle = Object.fromEntries(t.sections.map((s) => [s.title, s]));
  assert.equal(byTitle['Second Makeup'].gpa, 2);
  assert.equal(byTitle['Second Makeup'].creditHours, 4);
});

test('sections with no results are left out', () => {
  const t = buildYearTranscript(ENTRIES, '2023/2024');
  assert.deepEqual(t.sections.map((s) => s.title), ['Winter']);
});
