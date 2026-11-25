// Req 79: unit tests for the schedule validation rules (no database)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSchedule, mandatoryDueInTerm } from '../src/modules/eligible-courses/eligible-courses.rules.js';

// CSEN 401: 4 lecture hours (2 meetings), 2 tutorial hours (1), no lab; 6 credit hours
const csen401 = { _id: 'c1', code: 'CSEN 401', name: 'Computer Programming Lab', creditHours: 6, lectureHours: 4, tutorialHours: 2, labHours: 0 };
// MATH 103: 2 lecture hours, 2 tutorial hours; 4 credit hours
const math103 = { _id: 'c2', code: 'MATH 103', name: 'Calculus', creditHours: 4, lectureHours: 2, tutorialHours: 2, labHours: 0 };

const slot = (course, type, groupNumber, day, startTime, endTime, extra = {}) => ({
  _id: `${course.code}-${type}-${groupNumber}-${day}`,
  course,
  offering: { status: 'published' },
  type,
  groupNumber,
  day,
  startTime,
  endTime,
  maxCapacity: 30,
  assignedCount: 10,
  ...extra,
});

// A complete, valid CSEN 401 and MATH 103
const validSlots = () => [
  slot(csen401, 'Lecture', 1, 'Sat', '08:15', '09:45'),
  slot(csen401, 'Lecture', 1, 'Mon', '08:15', '09:45'),
  slot(csen401, 'Tutorial', 3, 'Sun', '10:00', '11:30', { lectureGroup: 1 }),
  slot(math103, 'Lecture', 2, 'Tue', '11:45', '13:15'),
  slot(math103, 'Tutorial', 5, 'Wed', '13:45', '15:15', { lectureGroup: 2 }),
];
const base = { allowance: 34 };
const types = (result) => result.issues.map((issue) => issue.type);

test('a complete schedule has no issues and is valid', () => {
  const result = validateSchedule({ ...base, slots: validSlots() });
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.summary, { blocking: 0, warnings: 0, valid: true });
  assert.equal(result.creditHours.selected, 10);
  assert.equal(result.creditHours.remaining, 24);
});

test('an empty schedule is blocking', () => {
  const result = validateSchedule({ ...base, slots: [] });
  assert.deepEqual(types(result), ['emptySchedule']);
  assert.equal(result.summary.valid, false);
});

test('a mandatory course not in the schedule is reported', () => {
  const mandatoryCandidates = [
    { courseCode: 'PHYS 101', courseName: 'Physics', reason: 'failed' },
    { courseCode: 'csen401', courseName: 'Computer Programming Lab', reason: 'unattended' }, // in the schedule
  ];
  const result = validateSchedule({ ...base, slots: validSlots(), mandatoryCandidates });
  assert.deepEqual(types(result), ['missingMandatory']);
  assert.equal(result.issues[0].courseCode, 'PHYS 101');
});

test('a course with tutorial hours but no tutorial is missing a slot', () => {
  const slots = validSlots().filter((s) => !(s.course === math103 && s.type === 'Tutorial'));
  const result = validateSchedule({ ...base, slots });
  assert.deepEqual(types(result), ['missingSlot']);
  assert.match(result.issues[0].message, /MATH 103 has no Tutorial/);
});

test('a lecture group with only some of its weekly meetings is missing a slot', () => {
  const slots = validSlots().filter((s) => !(s.course === csen401 && s.day === 'Mon'));
  const result = validateSchedule({ ...base, slots });
  assert.deepEqual(types(result), ['missingSlot']);
  assert.match(result.issues[0].message, /1 of its 2 weekly meetings/);
});

test('two groups of one type in a course are reported', () => {
  const slots = [...validSlots(), slot(math103, 'Tutorial', 6, 'Thu', '08:15', '09:45', { lectureGroup: 2 })];
  const result = validateSchedule({ ...base, slots });
  assert.deepEqual(types(result), ['duplicateGroup']);
});

test('a course whose prerequisite is not completed is reported', () => {
  const prerequisitesByCode = { 'CSEN 401': ['CSEN 301', 'MATH 101'] };
  const result = validateSchedule({ ...base, slots: validSlots(), prerequisitesByCode, passedCodes: ['MATH101'] });
  assert.deepEqual(types(result), ['prerequisite']);
  assert.match(result.issues[0].message, /CSEN 301/);
  assert.doesNotMatch(result.issues[0].message, /MATH 101/);
});

test('slots of an unpublished offering are reported once per course', () => {
  const slots = validSlots().map((s) => (s.course === csen401 ? { ...s, offering: { status: 'draft' } } : s));
  const result = validateSchedule({ ...base, slots });
  assert.deepEqual(types(result), ['unpublishedOffering']);
});

test('overlapping slots are a clash', () => {
  const slots = [...validSlots().filter((s) => s.course !== math103),
    slot(math103, 'Lecture', 2, 'Sat', '09:00', '10:30'),
    slot(math103, 'Tutorial', 5, 'Wed', '13:45', '15:15', { lectureGroup: 2 })];
  const result = validateSchedule({ ...base, slots });
  assert.deepEqual(types(result), ['clash']);
});

test('a slot holding more students than its capacity is reported', () => {
  const slots = validSlots();
  slots[0].assignedCount = 31;
  const result = validateSchedule({ ...base, slots });
  assert.deepEqual(types(result), ['overCapacity']);
});

test('credit hours over the allowance plus active (paid or deferred) extra hours are blocking', () => {
  const over = validateSchedule({ slots: validSlots(), allowance: 8 });
  assert.deepEqual(types(over), ['creditHours']);
  assert.match(over.issues[0].message, /2 over/);
  assert.equal(over.creditHours.remaining, 0);

  const withExtra = validateSchedule({ slots: validSlots(), allowance: 8, activeExtraHours: 2 });
  assert.deepEqual(withExtra.issues, []);
  assert.equal(withExtra.creditHours.allowed, 10);
  assert.equal(withExtra.creditHours.activeExtra, 2);
  assert.match(over.issues[0].message, /0 paid or deferred extra/);
});

test('a tutorial under another lecture group is only a warning', () => {
  const slots = validSlots().map((s) => (s.course === math103 && s.type === 'Tutorial' ? { ...s, lectureGroup: 1 } : s));
  const result = validateSchedule({ ...base, slots });
  assert.deepEqual(types(result), ['lectureGroupMismatch']);
  assert.deepEqual(result.summary, { blocking: 0, warnings: 1, valid: true });
});

test('blocking issues are listed before warnings', () => {
  const slots = validSlots()
    .map((s) => (s.course === math103 && s.type === 'Tutorial' ? { ...s, lectureGroup: 1 } : s));
  const result = validateSchedule({ slots, allowance: 8 });
  assert.deepEqual(types(result), ['creditHours', 'lectureGroupMismatch']);
});

test('with no allowance for the semester, credit hours are not checked (warning only)', () => {
  const result = validateSchedule({ slots: validSlots(), allowance: null });
  assert.deepEqual(types(result), ['creditHours']);
  assert.deepEqual(result.summary, { blocking: 0, warnings: 1, valid: true });
  assert.equal(result.creditHours.allowed, null);
  assert.equal(result.creditHours.remaining, null);
});

test('only the mandatory courses given in the term count: a Winter-only course is not missing from Spring', () => {
  const candidates = [
    { courseCode: 'CSEN 701', reason: 'failed' },
    { courseCode: 'CSEN 702', reason: 'unattended' },
    { courseCode: 'MATH 203', reason: 'failed' },
  ];
  // the term offers MATH 203 only (codes compared without spaces or case)
  assert.deepEqual(mandatoryDueInTerm(candidates, ['math203', 'CSEN 1001']).map((c) => c.courseCode), ['MATH 203']);
  assert.deepEqual(mandatoryDueInTerm(candidates, []), []);
  assert.equal(mandatoryDueInTerm(candidates, ['CSEN 701', 'CSEN 702', 'MATH 203']).length, 3);
});
