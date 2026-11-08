// Unit tests for activity-history.rules.js: Cairo calendar days for the req 124 date filter
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildDateRange, cairoDayStart, isCalendarDate } from '../src/modules/activity-history/activity-history.rules.js';

describe('isCalendarDate', () => {
  it('accepts real YYYY-MM-DD days only', () => {
    assert.equal(isCalendarDate('2026-11-08'), true);
    assert.equal(isCalendarDate('2028-02-29'), true);
    for (const bad of ['2026-02-30', '2026-13-01', '2026-1-5', '08/11/2026', '', undefined]) {
      assert.equal(isCalendarDate(bad), false, String(bad));
    }
  });
});

describe('cairoDayStart', () => {
  it('starts a winter day at 22:00 UTC the day before (UTC+2)', () => {
    assert.equal(cairoDayStart('2026-11-08').toISOString(), '2026-11-07T22:00:00.000Z');
  });

  it('starts a summer-time day at 21:00 UTC the day before (UTC+3)', () => {
    assert.equal(cairoDayStart('2026-07-15').toISOString(), '2026-07-14T21:00:00.000Z');
  });
});

describe('buildDateRange', () => {
  it('includes the whole "to" day', () => {
    const range = buildDateRange('2026-11-01', '2026-11-08');
    assert.equal(range.$gte.toISOString(), '2026-10-31T22:00:00.000Z');
    assert.equal(range.$lt.toISOString(), '2026-11-08T22:00:00.000Z');
  });

  it('allows an open end on either side, and no range at all', () => {
    assert.deepEqual(Object.keys(buildDateRange('2026-11-01')), ['$gte']);
    assert.deepEqual(Object.keys(buildDateRange(undefined, '2026-11-01')), ['$lt']);
    assert.equal(buildDateRange(), null);
  });
});
