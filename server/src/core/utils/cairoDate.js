// Calendar days in Cairo time, for filters such as "submitted from / to" (YYYY-MM-DD).
// Generic plumbing: a day in Cairo starts at a different UTC instant in summer and winter time.
const CAIRO = 'Africa/Cairo';
const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const offsetFormat = new Intl.DateTimeFormat('en-US', { timeZone: CAIRO, timeZoneName: 'longOffset' });

// Milliseconds Cairo is ahead of UTC at an instant ("GMT+03:00" -> 3 hours)
function cairoOffsetMs(instant) {
  const name = offsetFormat.formatToParts(instant).find((part) => part.type === 'timeZoneName')?.value ?? '';
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(name);
  if (!match) return 0;
  const minutes = Number(match[2]) * 60 + Number(match[3]);
  return (match[1] === '-' ? -1 : 1) * minutes * 60_000;
}

// True for a real calendar date such as 2026-11-12 (not 2026-02-30)
export function isCalendarDate(value) {
  const match = CALENDAR_DATE.exec(value ?? '');
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

// The instant a Cairo calendar day starts, e.g. 2026-11-12 -> 2026-11-11T22:00:00.000Z
export function startOfCairoDay(value) {
  const [year, month, day] = value.split('-').map(Number);
  const utcMidnight = Date.UTC(year, month - 1, day);
  // The offset is read twice: once near the answer, once at it, so a day after a clock change is right
  const guess = utcMidnight - cairoOffsetMs(new Date(utcMidnight));
  return new Date(utcMidnight - cairoOffsetMs(new Date(guess)));
}

// The instant the following Cairo day starts: the end (exclusive) of the given day
export function startOfNextCairoDay(value) {
  const [year, month, day] = value.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
  return startOfCairoDay(next);
}

const yearMonthFormat = new Intl.DateTimeFormat('en-US', { timeZone: CAIRO, year: 'numeric', month: 'numeric' });

// The calendar year and month in Cairo at an instant: → { year: 2026, month: 11 } (month 1..12)
export function cairoYearMonth(instant = new Date()) {
  const parts = Object.fromEntries(yearMonthFormat.formatToParts(instant).map((part) => [part.type, part.value]));
  return { year: Number(parts.year), month: Number(parts.month) };
}

// The Cairo calendar date of an instant as YYYY-MM-DD (toISOString would give the UTC day, which
// is still yesterday between midnight and 2-3 am in Cairo)
const calendarFormat = new Intl.DateTimeFormat('en-CA', { timeZone: CAIRO, year: 'numeric', month: '2-digit', day: '2-digit' });
export function cairoCalendarDate(instant = new Date()) {
  return calendarFormat.format(instant);
}
