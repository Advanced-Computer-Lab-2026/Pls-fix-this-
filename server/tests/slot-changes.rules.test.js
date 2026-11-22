// Reqs 44-47: unit tests for searching, filtering, opening and comparing slot-change requests (no database)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  textPattern,
  codePattern,
  submissionDateRange,
  buildListFilter,
  compareAlternatives,
  checkDecision,
  decisionNotification,
} from '../src/modules/slot-changes/slot-changes.rules.js';

// --- Req 48: approving or rejecting ---

const ready = { status: 'Ready for Student Review' };
const pending = { status: 'Pending' };
const alt = (slotId, extra = {}) => ({ slotId, type: 'Tutorial', groupNumber: 4, day: 'Tue', startTime: '10:00', endTime: '11:30', full: false, clashes: [], ...extra });
const comparisonOf = (...alternatives) => ({ alternatives });

test('req 48: a pending request can be rejected whatever the schedule', () => {
  const r = checkDecision({ request: pending, schedule: null, decision: 'Rejected' });
  assert.deepEqual([r.problems, r.conflicts], [[], []]);
});

test('req 48: an answered or withdrawn request cannot be answered again', () => {
  for (const status of ['Approved', 'Rejected', 'Withdrawn']) {
    const r = checkDecision({ request: { status }, schedule: ready, decision: 'Rejected' });
    assert.equal(r.conflicts.length, 1, status);
  }
});

test('req 48: approving picks a usable alternative', () => {
  const r = checkDecision({ request: pending, schedule: ready, decision: 'Approved', approvedSlotId: 'a1', comparison: comparisonOf(alt('a1')) });
  assert.deepEqual([r.problems, r.conflicts], [[], []]);
  assert.equal(r.chosen.slotId, 'a1');
});

test('req 48: a slot that is not an alternative is refused (400)', () => {
  const r = checkDecision({ request: pending, schedule: ready, decision: 'Approved', approvedSlotId: 'zz', comparison: comparisonOf(alt('a1')) });
  assert.equal(r.problems.length, 1);
});

test('req 48: a full or clashing alternative is refused (409)', () => {
  const full = checkDecision({ request: pending, schedule: ready, decision: 'Approved', approvedSlotId: 'a1', comparison: comparisonOf(alt('a1', { full: true })) });
  assert.match(full.conflicts.join(), /full/);
  const clash = checkDecision({ request: pending, schedule: ready, decision: 'Approved', approvedSlotId: 'a1', comparison: comparisonOf(alt('a1', { clashes: ['MATH 103 Lecture 1 (Tue 10:00-11:30)'] })) });
  assert.match(clash.conflicts.join(), /overlaps MATH 103/);
});

test('req 48: approving needs the schedule to still be Ready for Student Review', () => {
  for (const schedule of [null, { status: 'Processed' }, { status: 'Reopened' }]) {
    const r = checkDecision({ request: pending, schedule, decision: 'Approved', approvedSlotId: 'a1', comparison: comparisonOf(alt('a1')) });
    assert.equal(r.conflicts.length, 1, schedule?.status ?? 'no schedule');
  }
});

test('req 48: the student is told the new slot, or that it was rejected, with the note', () => {
  const ok = decisionNotification({ decision: 'Approved', courseCode: 'CSEN 401', componentType: 'Tutorial', chosen: alt('a1'), responseNote: 'Moved you' });
  assert.match(ok.message, /CSEN 401 tutorial slot was changed to Tutorial 4 on Tue 10:00-11:30\. Note: Moved you/);
  const no = decisionNotification({ decision: 'Rejected', courseCode: 'CSEN 401', componentType: 'Lab' });
  assert.equal(no.title, 'Slot change rejected');
  assert.doesNotMatch(no.message, /Note:/);
});

// --- Req 47: comparing the current slot with its alternatives ---

const course = { code: 'CSEN 401' };
const tut = (id, groupNumber, day, startTime, endTime, extra = {}) => ({
  _id: id, course, type: 'Tutorial', groupNumber, lectureGroup: 1, day, startTime, endTime, room: 'C7.2', maxCapacity: 25, assignedCount: 10, ...extra,
});
const current = tut('t3', 3, 'Sun', '10:00', '11:30');
// The student's week: the tutorial being changed, a lecture, and another course on Monday morning
const scheduleSlots = [
  { slotId: 't3', courseCode: 'CSEN 401', type: 'Tutorial', groupNumber: 3, day: 'Sun', startTime: '10:00', endTime: '11:30' },
  { slotId: 'l1', courseCode: 'CSEN 401', type: 'Lecture', groupNumber: 1, day: 'Sat', startTime: '08:15', endTime: '09:45' },
  { slotId: 'm1', courseCode: 'MATH 103', type: 'Lecture', groupNumber: 1, day: 'Mon', startTime: '08:15', endTime: '09:45' },
];
const compare = (candidates, extra = {}) =>
  compareAlternatives({ current, candidates, scheduleSlots, major: 'CSEN', lectureGroup: 1, ...extra });

test('req 47: the current slot is not its own alternative', () => {
  const { alternatives, current: shown } = compare([current, tut('t4', 4, 'Tue', '10:00', '11:30')]);
  assert.deepEqual(alternatives.map((a) => a.slotId), ['t4']);
  assert.equal(shown.slotId, 't3');
  assert.equal(shown.remainingCapacity, 15);
});

test('req 47: an alternative at the same time as the slot being given up does not clash with it', () => {
  const [a] = compare([tut('t5', 5, 'Sun', '10:00', '11:30')]).alternatives;
  assert.deepEqual(a.clashes, []);
  assert.equal(a.usable, true);
});

test('req 47: an alternative that overlaps the rest of the week lists the clash and is not usable', () => {
  const [a] = compare([tut('t6', 6, 'Mon', '08:15', '09:45')]).alternatives;
  assert.equal(a.clashes.length, 1);
  assert.match(a.clashes[0], /MATH 103 Lecture 1/);
  assert.equal(a.usable, false);
});

test('req 47: a full alternative is shown, marked full and not usable', () => {
  const [a] = compare([tut('t7', 7, 'Wed', '10:00', '11:30', { assignedCount: 25 })]).alternatives;
  assert.equal(a.full, true);
  assert.equal(a.remainingCapacity, 0);
  assert.equal(a.usable, false);
});

test('req 47: another major’s section and other types are left out; sections without a major stay', () => {
  const { alternatives } = compare([
    tut('d1', 8, 'Tue', '13:45', '15:15', { major: 'DMET' }),
    tut('any', 9, 'Tue', '15:45', '17:15', { major: undefined }),
    { ...tut('lab', 3, 'Wed', '08:15', '09:45'), type: 'Lab' },
  ]);
  assert.deepEqual(alternatives.map((a) => a.slotId), ['any']);
});

test('req 47: slots already in the schedule are not alternatives', () => {
  const { alternatives } = compare([tut('l1', 1, 'Sat', '08:15', '09:45')]);
  assert.deepEqual(alternatives, []);
});

test('req 47: usable first, then most seats left, then week order; with a summary', () => {
  const result = compare([
    tut('busy', 10, 'Mon', '08:15', '09:45'), // clashes
    tut('few', 11, 'Tue', '10:00', '11:30', { assignedCount: 22 }), // 3 left
    tut('many', 12, 'Thu', '10:00', '11:30', { assignedCount: 2 }), // 23 left
    tut('full', 13, 'Wed', '10:00', '11:30', { assignedCount: 25 }),
  ]);
  assert.deepEqual(result.alternatives.map((a) => a.slotId), ['many', 'few', 'busy', 'full']);
  assert.deepEqual(result.summary, { alternatives: 4, usable: 2, full: 1, clashing: 1 });
});

test('req 47: tutorials say whether they are under the student’s own lecture group', () => {
  const [mine, other] = compare([
    tut('mine', 14, 'Tue', '10:00', '11:30'),
    tut('other', 15, 'Tue', '11:45', '13:15', { lectureGroup: 2, assignedCount: 20 }),
  ]).alternatives;
  assert.equal(mine.sameLectureGroup, true);
  assert.equal(other.sameLectureGroup, false);
});

test('textPattern matches part of a student ID or name, in any case', () => {
  assert.ok(textPattern('58-10').test('58-1001'));
  assert.ok(textPattern('  sara ').test('Sara Ahmed'));
  assert.ok(!textPattern('omar').test('Sara Ahmed'));
});

test('textPattern treats regex characters literally', () => {
  assert.ok(textPattern('a.b').test('a.b'));
  assert.ok(!textPattern('a.b').test('axb'));
  assert.doesNotThrow(() => textPattern('(['));
});

test('codePattern matches part of a course code, ignoring case and spaces', () => {
  for (const text of ['csen401', 'CSEN 401', 'csen 4', 'sen4', '401']) {
    assert.ok(codePattern(text).test('CSEN 401'), text);
  }
  assert.ok(!codePattern('math').test('CSEN 401'));
});

test('a date-only "to" includes that whole day', () => {
  const range = submissionDateRange(new Date('2026-11-01'), new Date('2026-11-13'));
  assert.deepEqual(range, { $gte: new Date('2026-11-01'), $lt: new Date('2026-11-14') });
});

test('a "to" with a time is used as it is', () => {
  const to = new Date('2026-11-13T15:30:00Z');
  assert.deepEqual(submissionDateRange(null, to), { $lte: to });
});

test('no dates means no date filter', () => {
  assert.equal(submissionDateRange(undefined, undefined), null);
});

test('no search or filters gives an empty filter (everything the user may see)', () => {
  assert.deepEqual(buildListFilter({}), {});
});

test('every search and filter is combined with AND; the search matches the student OR the course', () => {
  const filter = buildListFilter({
    status: 'Pending',
    termId: 't1',
    studentScopes: [['s1', 's2'], ['s2', 's3']],
    search: { studentIds: ['s2'], courseIds: ['c9'] },
    courseIds: ['c1'],
    from: new Date('2026-11-01'),
  });
  assert.deepEqual(filter, {
    $and: [
      { status: 'Pending' },
      { termId: 't1' },
      { student: { $in: ['s1', 's2'] } },
      { student: { $in: ['s2', 's3'] } },
      { $or: [{ student: { $in: ['s2'] } }, { courseId: { $in: ['c9'] } }] },
      { courseId: { $in: ['c1'] } },
      { createdAt: { $gte: new Date('2026-11-01') } },
    ],
  });
});

test('a search that matches nothing still filters (and finds nothing)', () => {
  const filter = buildListFilter({ search: { studentIds: [], courseIds: [] } });
  assert.deepEqual(filter, { $and: [{ $or: [{ student: { $in: [] } }, { courseId: { $in: [] } }] }] });
});

// --- Req 46: who may open one request ---
import { canViewSlotChange } from '../src/modules/slot-changes/slot-changes.rules.js';

test('a Coordinator may open any request', () => {
  assert.equal(canViewSlotChange({ id: 'c1', role: 'coordinator' }, { advisorId: 'a1' }), true);
});

test("an Advisor may open only their own students' requests (advisorId bare or populated)", () => {
  const advisor = { id: 'a1', role: 'advisor' };
  assert.equal(canViewSlotChange(advisor, { advisorId: 'a1' }), true);
  assert.equal(canViewSlotChange(advisor, { advisorId: { _id: 'a1', fullName: 'A' } }), true);
  assert.equal(canViewSlotChange(advisor, { advisorId: 'a2' }), false);
  assert.equal(canViewSlotChange(advisor, { advisorId: null }), false);
  assert.equal(canViewSlotChange(advisor, undefined), false);
});

test('other roles may not open requests', () => {
  assert.equal(canViewSlotChange({ id: 'a1', role: 'administrator' }, { advisorId: 'a1' }), false);
});
