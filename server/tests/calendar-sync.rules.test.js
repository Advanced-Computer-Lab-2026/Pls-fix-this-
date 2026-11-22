// Unit tests for the calendar-sync rules: pure functions, no database
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  localDate, addDays, firstOccurrence, weeklyUntil, eventTitle, eventDescription,
  buildRecurringEvent, buildCalendarEvents, teachingPeriod, isStateExpired, callbackRedirect,
} from '../src/modules/calendar-sync/calendar-sync.rules.js';

const TZ = 'Africa/Cairo';
const slot = {
  slotId: 'slot1',
  courseCode: 'CSEN 501',
  courseName: 'Databases',
  type: 'Lecture',
  groupNumber: 1,
  day: 'Mon',
  startTime: '08:30',
  endTime: '10:00',
  room: 'H14',
  instructor: 'Dr. Amr',
};

describe('calendar-sync rules', () => {
  it('localDate gives the Cairo calendar day of an instant', () => {
    assert.equal(localDate(new Date('2026-09-15T00:00:00Z'), TZ), '2026-09-15');
    // 22:30 UTC is already the next day in Cairo (UTC+2 / +3)
    assert.equal(localDate(new Date('2026-09-14T22:30:00Z'), TZ), '2026-09-15');
    assert.equal(localDate(new Date('2026-12-31T21:59:00Z'), TZ), '2026-12-31');
  });

  it('addDays crosses month and year ends', () => {
    assert.equal(addDays('2026-12-30', 3), '2027-01-02');
    assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  });

  it('firstOccurrence finds the first matching weekday on or after the start', () => {
    // 2026-09-15 is a Tuesday
    assert.equal(firstOccurrence('2026-09-15', 'Tue'), '2026-09-15');
    assert.equal(firstOccurrence('2026-09-15', 'Wed'), '2026-09-16');
    assert.equal(firstOccurrence('2026-09-15', 'Thu'), '2026-09-17');
    assert.equal(firstOccurrence('2026-09-15', 'Sat'), '2026-09-19');
    assert.equal(firstOccurrence('2026-09-15', 'Sun'), '2026-09-20');
    assert.equal(firstOccurrence('2026-09-15', 'Mon'), '2026-09-21');
    assert.throws(() => firstOccurrence('2026-09-15', 'Funday'), /Unknown day/);
  });

  it('weeklyUntil ends the recurrence on the last teaching day, in UTC', () => {
    assert.equal(weeklyUntil('2026-12-31'), 'RRULE:FREQ=WEEKLY;UNTIL=20261231T235959Z');
  });

  it('the title has course code, name, type and group', () => {
    assert.equal(eventTitle(slot), 'CSEN 501 Databases (Lecture 1)');
  });

  it('the description lists room and instructor only when present', () => {
    const full = eventDescription(slot);
    assert.match(full, /Course: CSEN 501 - Databases/);
    assert.match(full, /Type: Lecture 1/);
    assert.match(full, /Time: Mon 08:30-10:00/);
    assert.match(full, /Room: H14/);
    assert.match(full, /Instructor: Dr. Amr/);

    const bare = eventDescription({ ...slot, room: '', instructor: null });
    assert.doesNotMatch(bare, /Room|Instructor/);
  });

  it('builds a weekly recurring event in the university timezone', () => {
    const event = buildRecurringEvent(slot, { startDate: '2026-09-15', endDate: '2026-12-31' }, { timeZone: TZ, termId: 't1' });
    assert.deepEqual(event.start, { dateTime: '2026-09-21T08:30:00', timeZone: TZ });
    assert.deepEqual(event.end, { dateTime: '2026-09-21T10:00:00', timeZone: TZ });
    assert.deepEqual(event.recurrence, ['RRULE:FREQ=WEEKLY;UNTIL=20261231T235959Z']);
    assert.equal(event.location, 'H14');
    assert.equal(event.summary, 'CSEN 501 Databases (Lecture 1)');
    assert.deepEqual(event.extendedProperties.private, { source: 'guc-scheduling', termId: 't1', slotId: 'slot1' });
  });

  it('leaves out a slot whose weekday never falls in the period', () => {
    // a one-day period on a Tuesday has no Monday
    assert.equal(buildRecurringEvent(slot, { startDate: '2026-09-15', endDate: '2026-09-15' }, { timeZone: TZ, termId: 't1' }), null);
  });

  it('turns a term and its slots into events', () => {
    const term = { teachingStartDate: new Date('2026-09-15'), teachingEndDate: new Date('2026-12-31') };
    assert.deepEqual(teachingPeriod(term, TZ), { startDate: '2026-09-15', endDate: '2026-12-31' });
    const events = buildCalendarEvents([slot, { ...slot, slotId: 's2', day: 'Sat', type: 'Lab' }], term, { timeZone: TZ, termId: 't1' });
    assert.equal(events.length, 2);
    assert.equal(events[1].start.dateTime, '2026-09-19T08:30:00');
  });

  it('an OAuth state expires', () => {
    const now = new Date('2026-11-12T10:00:00Z');
    assert.equal(isStateExpired(new Date('2026-11-12T10:05:00Z'), now), false);
    assert.equal(isStateExpired(new Date('2026-11-12T09:59:00Z'), now), true);
    assert.equal(isStateExpired(undefined, now), true);
  });

  it('the callback goes back to the schedule page with the outcome', () => {
    assert.equal(
      callbackRedirect('http://localhost:5173', { termId: 'abc', outcome: 'synced', events: 4 }),
      'http://localhost:5173/schedule?termId=abc&calendar=synced&events=4'
    );
    assert.match(callbackRedirect('http://x', { outcome: 'error', reason: 'No access' }), /calendar=error&reason=No\+access/);
  });
});
