// Reqs 44-45: unit tests for searching and filtering slot-change requests (no database)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  textPattern,
  codePattern,
  submissionDateRange,
  buildListFilter,
} from '../src/modules/slot-changes/slot-changes.rules.js';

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
