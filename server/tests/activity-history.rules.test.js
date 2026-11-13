// Unit tests for activity-history.rules.js: Cairo calendar days for the req 124 date filter
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDateRange, cairoDayStart, isCalendarDate, EXPORT_COLUMNS, formatCairoDateTime, toExportLine,
} from '../src/modules/activity-history/activity-history.rules.js';
import { toCsv } from '../src/core/utils/toCsv.js';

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

describe('export helpers (req 126)', () => {
  it('formats dates in Cairo time', () => {
    assert.equal(formatCairoDateTime('2026-11-08T21:59:00Z'), '08/11/2026, 23:59');
  });

  it('flattens a history row into one export line', () => {
    const line = toExportLine({
      occurredAt: '2026-11-05T10:00:00Z', studentId: '58-1001', action: 'reopened', scheduleVersion: 2,
      staff: { fullName: 'Mona', gucEmail: 'mona@guc.edu.eg', role: 'coordinator' }, reopenReason: 'Clash',
    });
    assert.deepEqual(line, {
      occurredAt: '05/11/2026, 12:00', studentId: '58-1001', action: 'Reopened', scheduleVersion: 2,
      staffName: 'Mona', staffEmail: 'mona@guc.edu.eg', staffRole: 'coordinator', reopenReason: 'Clash',
    });
  });

  it('fits the PDF columns on a landscape A4 page', () => {
    assert.equal(EXPORT_COLUMNS.reduce((sum, c) => sum + c.width, 0), 742);
  });
});

describe('toCsv', () => {
  it('quotes commas and quotes, and defuses spreadsheet formulas', () => {
    const csv = toCsv([{ header: 'A', key: 'a' }, { header: 'B', key: 'b' }], [{ a: 'x, "y"', b: '=SUM(1)' }, { a: null, b: 3 }]);
    assert.equal(csv, '\uFEFFA,B\r\n"x, ""y""",\'=SUM(1)\r\n,3\r\n');
  });
});