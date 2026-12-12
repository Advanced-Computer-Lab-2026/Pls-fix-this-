// Unit tests for the calendar-sync rules: pure functions, no database
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  localDate, addDays, firstOccurrence, weeklyUntil, eventTitle, eventDescription,
  buildRecurringEvent, buildCalendarEvents, teachingPeriod, isStateExpired, callbackRedirect,
  hasReadScope, daysInRange, isRangeTooLong, isEndAfterStart, toEventSummary, localDateTime, mergeEvents,
  buildOneOffEvent, eventKeysOf, MAX_RANGE_DAYS,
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

describe('calendar-sync rules for the assistant', () => {
  const APP = 'https://www.googleapis.com/auth/calendar.app.created';
  const READ = 'https://www.googleapis.com/auth/calendar.events.readonly';

  it('knows when the granted scopes let the app read the student\'s events', () => {
    assert.equal(hasReadScope(`${APP} ${READ}`), true);
    assert.equal(hasReadScope('https://www.googleapis.com/auth/calendar'), true);
    assert.equal(hasReadScope(APP), false); // a connection made before the assistant could read
    assert.equal(hasReadScope(undefined), false);
    assert.equal(hasReadScope(`${READ}x`), false); // no partial matches
  });

  it('counts the days of a range, both included, and caps it', () => {
    assert.equal(daysInRange('2026-12-15', '2026-12-15'), 1);
    assert.equal(daysInRange('2026-12-28', '2027-01-03'), 7);
    assert.equal(isRangeTooLong('2026-12-01', '2026-12-31'), false);
    assert.equal(MAX_RANGE_DAYS, 31);
    assert.equal(isRangeTooLong('2026-12-01', '2027-01-01'), true);
  });

  it('needs an end after the start', () => {
    assert.equal(isEndAfterStart('10:00', '11:00'), true);
    assert.equal(isEndAfterStart('10:00', '10:00'), false);
    assert.equal(isEndAfterStart('14:30', '09:00'), false);
  });

  it('gives Google times in Cairo time, whatever offset Google used', () => {
    assert.equal(localDateTime('2026-12-15T11:00:00Z', TZ), '2026-12-15T13:00'); // winter, UTC+2
    assert.equal(localDateTime('2026-07-15T11:00:00Z', TZ), '2026-07-15T14:00'); // summer, UTC+3
    assert.equal(localDateTime('2026-12-15T23:30:00Z', TZ), '2026-12-16T01:30'); // the next day in Cairo
  });

  it('reads an event as title, time, place and calendar only', () => {
    const timed = toEventSummary({
      summary: 'Dentist', location: 'Maadi', description: 'private notes', attendees: [{ email: 'x@y.z' }],
      start: { dateTime: '2026-12-15T15:00:00+02:00' }, end: { dateTime: '2026-12-15T16:00:00+02:00' },
    }, 'Main', TZ);
    assert.deepEqual(timed, { title: 'Dentist', start: '2026-12-15T15:00', end: '2026-12-15T16:00', allDay: false, location: 'Maadi', calendar: 'Main' });

    // Google ends an all-day event on the next day: shown as the day it covers
    const allDay = toEventSummary({ start: { date: '2026-12-20' }, end: { date: '2026-12-21' } }, 'Main', TZ);
    assert.deepEqual(allDay, { title: '(no title)', start: '2026-12-20', end: '2026-12-20', allDay: true, calendar: 'Main' });

    const gucClass = toEventSummary(buildRecurringEvent(slot, { startDate: '2026-09-15', endDate: '2026-12-31' }, { timeZone: TZ, termId: 't1' }), 'GUC Schedule', TZ);
    assert.equal(gucClass.gucClass, true);
  });

  it('merges calendars in start order', () => {
    const merged = mergeEvents([
      [{ title: 'b', start: '2026-12-15T15:00' }, { title: 'd', start: '2026-12-16T09:00' }],
      [{ title: 'a', start: '2026-12-15' }, { title: 'c', start: '2026-12-15T16:00' }],
    ]);
    assert.deepEqual(merged.map((event) => event.title), ['a', 'b', 'c', 'd']);
  });

  it('builds a one-time event in Cairo time, marked as added from the assistant', () => {
    const event = buildOneOffEvent(
      { title: 'CSEN 701 quiz', date: '2026-12-17', startTime: '10:00', endTime: '11:00', location: 'C7.203', notes: 'Chapters 1-3' },
      { timeZone: TZ }
    );
    assert.deepEqual(event.start, { dateTime: '2026-12-17T10:00:00', timeZone: TZ });
    assert.deepEqual(event.end, { dateTime: '2026-12-17T11:00:00', timeZone: TZ });
    assert.equal(event.recurrence, undefined); // never repeats
    assert.equal(event.summary, 'CSEN 701 quiz');
    assert.equal(event.location, 'C7.203');
    assert.match(event.description, /^Chapters 1-3\n\nAdded from the GUC scheduling assistant\.$/);
    assert.equal(event.extendedProperties.private.source, 'guc-assistant');
    assert.equal(buildOneOffEvent({ title: 't', date: '2026-12-17', startTime: '10:00', endTime: '11:00' }, { timeZone: TZ }).location, undefined);
  });
});

describe('calendar-sync rules for adding several events (the exams)', () => {
  it('builds an all-day event (Google ends it the next day) and saves the key', () => {
    const event = buildOneOffEvent({ title: 'CSEN 905 Alternate midterm', date: '2027-01-31', allDay: true, key: 'exam:x:2027-01-31:day' }, { timeZone: TZ });
    assert.deepEqual(event.start, { date: '2027-01-31' });
    assert.deepEqual(event.end, { date: '2027-02-01' });
    assert.deepEqual(event.extendedProperties.private, { source: 'guc-assistant', eventKey: 'exam:x:2027-01-31:day' });
  });

  it('keeps a timed event without a key as before', () => {
    const event = buildOneOffEvent({ title: 't', date: '2026-12-17', startTime: '10:00', endTime: '11:00' }, { timeZone: TZ });
    assert.deepEqual(event.extendedProperties.private, { source: 'guc-assistant' });
  });

  it('collects the keys of the events already added', () => {
    const keys = eventKeysOf([
      { extendedProperties: { private: { source: 'guc-assistant', eventKey: 'a' } } },
      { extendedProperties: { private: { source: 'guc-assistant' } } },
      {},
    ]);
    assert.deepEqual([...keys], ['a']);
  });
});
