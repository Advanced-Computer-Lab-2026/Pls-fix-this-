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
      private: { source: SOURCE_SYNC, termId: String(termId), slotId: String(slot.slotId) },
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

// ---------- Reading the student's calendars, and one-time events (the assistant) ----------

// Any of these granted scopes lets the app read the student's events
const READ_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events.readonly',
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar',
];

// Whether the scopes Google granted (space-separated) let the app read the student's events
export function hasReadScope(scope) {
  const granted = String(scope ?? '').split(/\s+/);
  return READ_SCOPES.some((needed) => granted.includes(needed));
}

// The longest range the student's events are read for at once
export const MAX_RANGE_DAYS = 31;

// Days from one "YYYY-MM-DD" to another, both included (1 for the same day)
export const daysInRange = (fromYmd, toYmd) => Math.round((toUtc(toYmd) - toUtc(fromYmd)) / 86_400_000) + 1;
export const isRangeTooLong = (fromYmd, toYmd) => daysInRange(fromYmd, toYmd) > MAX_RANGE_DAYS;

// "HH:mm" -> minutes since midnight
const minutes = (hhmm) => {
  const [hours, mins] = String(hhmm).split(':').map(Number);
  return hours * 60 + mins;
};
export const isEndAfterStart = (startTime, endTime) => minutes(endTime) > minutes(startTime);

// Where an event the app created came from (extendedProperties.private.source)
export const SOURCE_SYNC = 'guc-scheduling'; // the weekly classes (buildRecurringEvent)
export const SOURCE_ASSISTANT = 'guc-assistant'; // added from the assistant (buildOneOffEvent)

// A Google event as the assistant reads it: what, when, where and which calendar. No description,
// attendees or links, so as little of the student's personal data as possible reaches the model.
// start/end: "YYYY-MM-DDTHH:mm" in the university timezone for a timed event, "YYYY-MM-DD" for an
// all-day one (Google's end date of an all-day event is the day after, so it is moved back a day).
export function toEventSummary(event, calendar, timeZone) {
  const allDay = Boolean(event.start?.date);
  const at = (point) => (point?.dateTime ? localDateTime(point.dateTime, timeZone) : point?.date ?? null);
  return {
    title: event.summary || '(no title)',
    start: at(event.start),
    end: allDay && event.end?.date ? addDays(event.end.date, -1) : at(event.end),
    allDay,
    ...(event.location ? { location: event.location } : {}),
    calendar,
    ...(event.extendedProperties?.private?.source === SOURCE_SYNC ? { gucClass: true } : {}),
  };
}

// "2026-12-15T13:00:00+02:00" -> "2026-12-15T13:00" in the timezone
export function localDateTime(instant, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    })
      .formatToParts(new Date(instant))
      .map(({ type, value }) => [type, value])
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

// Several calendars' event summaries as one list in start order (an all-day event first on its day)
export function mergeEvents(lists) {
  return lists.flat().sort((a, b) => String(a.start).localeCompare(String(b.start)));
}

// One event that does not repeat (a quiz, a meeting, an exam), in the university timezone.
// input: { title, date: 'YYYY-MM-DD', startTime: 'HH:mm', endTime: 'HH:mm', location?, notes?,
//   allDay?, key? }. allDay: the whole day, without times (Google's end date is the day after).
// key: a stable name for what the event stands for (e.g. one exam at one time), saved on the event
// so adding the same thing again can be skipped (addEvents)
export function buildOneOffEvent({ title, date, startTime, endTime, location, notes, allDay = false, key }, { timeZone }) {
  return {
    summary: title,
    location: location || undefined,
    description: [notes, 'Added from the GUC scheduling assistant.'].filter(Boolean).join('\n\n'),
    start: allDay ? { date } : { dateTime: `${date}T${startTime}:00`, timeZone },
    end: allDay ? { date: addDays(date, 1) } : { dateTime: `${date}T${endTime}:00`, timeZone },
    reminders: { useDefault: true },
    extendedProperties: { private: { source: SOURCE_ASSISTANT, ...(key ? { eventKey: key } : {}) } },
  };
}

// The most one-time events added in one go (a term's midterms, finals and make-ups fit)
export const MAX_EVENTS_AT_ONCE = 30;

// The keys already used by the assistant's events (from Google's raw events)
export const eventKeysOf = (events = []) =>
  new Set(events.map((event) => event.extendedProperties?.private?.eventKey).filter(Boolean));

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
