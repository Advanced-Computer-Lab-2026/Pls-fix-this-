// Unit tests for pure rules of the course offerings module (no database).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { assignSlotMajors, findMissingGroups } from '../src/modules/courseOfferings/courseOfferings.rules.js';

const slot = (type, groupNumber, extra = {}) => ({ type, groupNumber, day: 'Sat', startTime: '08:15', endTime: '09:45', room: 'R1', ...extra });
const BOTH = [{ major: 'CSEN', semester: 5 }, { major: 'DMET', semester: 5 }];
const CSEN_ONLY = [{ major: 'CSEN', semester: 5 }];

describe('assignSlotMajors: which major a tutorial or lab section is for', () => {
  it('fills in the only major of a one-major offering and leaves lectures without one', () => {
    const { slots, problems } = assignSlotMajors([slot('Lecture', 1), slot('Tutorial', 1), slot('Lab', 1)], CSEN_ONLY);
    assert.deepEqual(problems, []);
    assert.deepEqual(slots.map((s) => s.major), [undefined, 'CSEN', 'CSEN']);
  });

  it('asks for the major of every tutorial and lab when the offering is open to two majors', () => {
    const { problems } = assignSlotMajors([slot('Lecture', 1), slot('Tutorial', 1), slot('Lab', 2, { major: 'DMET' })], BOTH);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /Tutorial 1 .*say which major this section is for \(CSEN or DMET\)/);
  });

  it('accepts sections split between the majors, with the lecture shared', () => {
    const given = [slot('Lecture', 1), slot('Tutorial', 1, { major: 'CSEN' }), slot('Tutorial', 2, { major: 'DMET' })];
    const { slots, problems } = assignSlotMajors(given, BOTH);
    assert.deepEqual(problems, []);
    assert.deepEqual(slots.map((s) => s.major), [undefined, 'CSEN', 'DMET']);
  });

  it('refuses a major on a lecture, and a major the offering is not open to', () => {
    assert.match(assignSlotMajors([slot('Lecture', 1, { major: 'CSEN' })], BOTH).problems[0], /a lecture is shared by the majors/);
    assert.match(assignSlotMajors([slot('Tutorial', 1, { major: 'DMET' })], CSEN_ONLY).problems[0], /DMET is not one of the offering's majors \(CSEN\)/);
  });

  it('keeps every weekly meeting of a group with one major', () => {
    const twice = [slot('Tutorial', 1, { major: 'CSEN' }), slot('Tutorial', 1, { major: 'DMET', day: 'Sun' })];
    assert.match(assignSlotMajors(twice, BOTH).problems.join(' | '), /Tutorial 1 is listed for CSEN and for DMET/);
  });
});

describe('findMissingGroups: groups another course of the study group lacks', () => {
  it('carries the major of the group, so it can be added for the same major', () => {
    const mine = [slot('Lecture', 1), slot('Tutorial', 1, { lectureGroup: 1, major: 'CSEN' }), slot('Tutorial', 2, { lectureGroup: 1, major: 'DMET' })];
    const missing = findMissingGroups(mine, { tutorialHours: 2, labHours: 0 }, [slot('Tutorial', 1, { lectureGroup: 1 })]);
    assert.deepEqual(missing, [{ type: 'Tutorial', groupNumber: 2, lectureGroup: 1, major: 'DMET' }]);
  });
});

// --- A semester's groups, per major ---
import { majorPartition, checkMajorGroups, isFlexibleCourse } from '../src/modules/courseOfferings/courseOfferings.rules.js';

const sec = (n, lectureGroup, major, type = 'Tutorial') => ({ type, groupNumber: n, lectureGroup, major });
const lec = (n) => ({ type: 'Lecture', groupNumber: n });

describe('majorPartition: one major\'s tutorial groups, by the lecture they attend', () => {
  it('splits CSEN into its lecture groups and ignores DMET\'s sections', () => {
    const slots = [lec(1), lec(2), sec(1, 1, 'CSEN'), sec(2, 1, 'CSEN'), sec(1, 1, 'CSEN', 'Lab'), sec(3, 2, 'CSEN'), sec(21, 2, 'DMET')];
    assert.deepEqual(majorPartition(slots, 'CSEN', ['CSEN', 'DMET']), [[1, 2], [3]]);
    assert.deepEqual(majorPartition(slots, 'DMET', ['CSEN', 'DMET']), [[21]]);
  });
  it('a single-major offering\'s sections without a major are that major\'s', () => {
    assert.deepEqual(majorPartition([lec(1), { type: 'Tutorial', groupNumber: 4, lectureGroup: 1 }], 'CSEN', ['CSEN']), [[4]]);
  });
});

describe('checkMajorGroups: a new offering has each major\'s groups', () => {
  const references = { CSEN: { code: 'MATH 501', partition: [[1, 2], [3, 4]] }, DMET: { code: 'DMET 501', partition: [[21, 22]] } };
  it('passes with the same groups, whichever CSEN lecture DMET\'s lecture group attends', () => {
    const mine = { CSEN: [[1, 2], [3, 4]], DMET: [[21, 22]] };
    assert.deepEqual(checkMajorGroups({ code: 'DB 501', semester: 5, mine, references }), []);
  });
  it('names the missing group and the course that set them', () => {
    const [problem] = checkMajorGroups({ code: 'DB 501', semester: 5, mine: { CSEN: [[1, 2], [3]] }, references: { CSEN: references.CSEN } });
    assert.match(problem, /DB 501 must have the same groups for CSEN semester 5 as MATH 501/);
    assert.match(problem, /Missing: 4\./);
  });
  it('catches the same groups split between the lectures differently', () => {
    const [problem] = checkMajorGroups({ code: 'DB 501', semester: 5, mine: { CSEN: [[1], [2, 3, 4]] }, references: { CSEN: references.CSEN } });
    assert.match(problem, /split between the lectures differently/);
  });
  it('a major nothing has set yet is free (this course sets it)', () => {
    assert.deepEqual(checkMajorGroups({ code: 'DB 501', semester: 5, mine: { DMET: [[30]] }, references: { DMET: null } }), []);
  });
  it('electives and humanities are flexible, core courses are not', () => {
    assert.equal(isFlexibleCourse({ courseType: 'elective' }), true);
    assert.equal(isFlexibleCourse({ courseType: 'huma' }), true);
    assert.equal(isFlexibleCourse({ courseType: 'core' }), false);
  });
});
