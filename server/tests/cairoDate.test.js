import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isCalendarDate, startOfCairoDay, startOfNextCairoDay } from '../src/core/utils/cairoDate.js';

test('only real YYYY-MM-DD dates are calendar dates', () => {
  for (const value of ['2026-11-12', '2024-02-29']) assert.ok(isCalendarDate(value), value);
  for (const value of ['2026-02-30', '2026-13-01', '2026-1-1', '12/11/2026', '', null, undefined]) {
    assert.ok(!isCalendarDate(value), String(value));
  }
});

test('a Cairo day starts two hours before UTC midnight in winter time', () => {
  assert.equal(startOfCairoDay('2026-11-12').toISOString(), '2026-11-11T22:00:00.000Z');
  assert.equal(startOfNextCairoDay('2026-11-12').toISOString(), '2026-11-12T22:00:00.000Z');
});

test('a Cairo day starts three hours before UTC midnight in summer time', () => {
  assert.equal(startOfCairoDay('2026-07-15').toISOString(), '2026-07-14T21:00:00.000Z');
});

test('the next day is found across a month and a year end', () => {
  assert.equal(startOfNextCairoDay('2026-12-31').toISOString(), '2026-12-31T22:00:00.000Z');
  assert.equal(startOfNextCairoDay('2026-11-30').toISOString(), '2026-11-30T22:00:00.000Z');
});
