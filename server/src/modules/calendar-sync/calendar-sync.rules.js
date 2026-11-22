// Rules: pure calendar-sync logic. Plain input in, answer out: no database, no HTTP.
// Turns a processed weekly schedule into recurring calendar events for the teaching period.

// GUC teaches Saturday to Thursday; JavaScript's getUTCDay() numbering
export const DAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

// Google Calendar's event colours, one per slot type (same idea as the web grid's tones)
export const SLOT_COLORS = { Lecture: '9', Tutorial: '10', Lab: '6' };

// The calendar day a moment falls on in a timezone, as "YYYY-MM-DD". Teaching dates are stored as
// instants; what counts is the day it is in Cairo.
export function localDate(date, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(new Date(date))
      .map(({ type, value }) => [type, value])
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

// Day arithmetic on "YYYY-MM-DD" strings, done in UTC so no timezone or DST shift can interfere
const toUtc = (ymd) => new Date(`${ymd}T00:00:00Z`);
const fromUtc = (date) => date.toISOString().slice(0, 10);

export function addDays(ymd, days) {
  const date = toUtc(ymd);
  date.setUTCDate(date.getUTCDate() + days);
  return fromUtc(date);
}

// The first date on or after startYmd that falls on day ("Sat" … "Thu")
export function firstOccurrence(startYmd, day) {
  const target = DAY_INDEX[day];
  if (target === undefined) throw new Error(`Unknown day: ${day}`);
  const gap = (target - toUtc(startYmd).getUTCDay() + 7) % 7;
  return addDays(startYmd, gap);
}

// Weekly until the last teaching day. RFC 5545 needs UNTIL in UTC when the start has a timezone;
// 23:59:59Z on the last day is 01:59/02:59 Cairo the next morning, before any class starts.
export function weeklyUntil(endYmd) {
  return `RRULE:FREQ=WEEKLY;UNTIL=${endYmd.replaceAll('-', '')}T235959Z`;
}

// "CSEN 501 Databases (Lecture 1)"
export function eventTitle(slot) {
  const course = [slot.courseCode, slot.courseName].filter(Boolean).join(' ');
  const group = [slot.type, slot.groupNumber].filter((part) => part !== undefined && part !== null).join(' ');
  return group ? `${course} (${group})` : course;
}

// One line per fact; room and instructor only when the slot has them
export function eventDescription(slot) {
  const lines = [
    `Course: ${[slot.courseCode, slot.courseName].filter(Boolean).join(' - ')}`,
    `Type: ${slot.type}${slot.groupNumber ? ` ${slot.groupNumber}` : ''}`,
    `Time: ${slot.day} ${slot.startTime}-${slot.endTime}`,
  ];
  if (slot.room) lines.push(`Room: ${slot.room}`);
  if (slot.instructor) lines.push(`Instructor: ${slot.instructor}`);
  lines.push('', 'Synced from the GUC scheduling system.');
  return lines.join('\n');
}

// One Google Calendar event that repeats every week of the teaching period, in the university
// timezone. null when the slot's weekday never falls inside the period.
// period: { startDate: 'YYYY-MM-DD', endDate: 'YYYY-MM-DD' } (already in the university timezone)
export function buildRecurringEvent(slot, period, { timeZone, termId }) {
  const first = firstOccurrence(period.startDate, slot.day);
  if (first > period.endDate) return null;

  return {
    summary: eventTitle(slot),
    location: slot.room || undefined,
    description: eventDescription(slot),
    start: { dateTime: `${first}T${slot.startTime}:00`, timeZone },
    end: { dateTime: `${first}T${slot.endTime}:00`, timeZone },
    recurrence: [weeklyUntil(period.endDate)],
    colorId: SLOT_COLORS[slot.type],
    reminders: { useDefault: true },
    // Lets anyone tell the app's events apart from the student's own
    extendedProperties: {
      private: { source: 'guc-scheduling', termId: String(termId), slotId: String(slot.slotId) },
    },
  };
}

// The teaching period of a term as calendar days in the university timezone
export function teachingPeriod(term, timeZone) {
  return {
    startDate: localDate(term.teachingStartDate, timeZone),
    endDate: localDate(term.teachingEndDate, timeZone),
  };
}

// Every slot of a schedule as a recurring event (slots outside the period are left out)
export function buildCalendarEvents(slots, term, { timeZone, termId }) {
  const period = teachingPeriod(term, timeZone);
  return slots
    .map((slot) => buildRecurringEvent(slot, period, { timeZone, termId }))
    .filter(Boolean);
}

// The OAuth state expires so an old consent link cannot be replayed
export function isStateExpired(expiresAt, now = new Date()) {
  return !expiresAt || new Date(expiresAt) <= now;
}

// Where the callback sends the student back to: their schedule page, with the outcome in the query
export function callbackRedirect(clientUrl, { termId, outcome, events, reason }) {
  const params = new URLSearchParams();
  if (termId) params.set('termId', String(termId));
  params.set('calendar', outcome); // synced | error
  if (events !== undefined) params.set('events', String(events));
  if (reason) params.set('reason', reason);
  return `${clientUrl}/schedule?${params}`;
}
