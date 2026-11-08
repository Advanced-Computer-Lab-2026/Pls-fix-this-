// Rules: pure activity-history logic. Plain input in, answer out; no database, no HTTP.

// The schedule actions that are recorded (Team 4's reqs 81 process, 82 reopen)
export const ACTION_TYPES = ['processed', 'reopened'];

// Dates in the filter are calendar days in Cairo, written YYYY-MM-DD
export const TIME_ZONE = 'Africa/Cairo';
export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// True for a real calendar day ("2026-02-30" is false)
export function isCalendarDate(text) {
  if (typeof text !== 'string' || !DATE_PATTERN.test(text)) return false;
  const [y, m, d] = text.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

// Minutes Cairo is ahead of UTC at a given instant (120 in winter, 180 in summer time)
function cairoOffsetMinutes(instant) {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, timeZoneName: 'longOffset' })
    .formatToParts(instant)
    .find((part) => part.type === 'timeZoneName').value; // e.g. "GMT+02:00"
  const match = name.match(/([+-])(\d{2}):(\d{2})/);
  if (!match) return 0;
  const minutes = Number(match[2]) * 60 + Number(match[3]);
  return match[1] === '-' ? -minutes : minutes;
}

// The UTC instant at which a Cairo calendar day starts
export function cairoDayStart(text) {
  const [y, m, d] = text.split('-').map(Number);
  const utcMidnight = Date.UTC(y, m - 1, d);
  // Checked twice so a day on which the clocks change still starts at the right moment
  const guess = utcMidnight - cairoOffsetMinutes(new Date(utcMidnight)) * 60_000;
  return new Date(utcMidnight - cairoOffsetMinutes(new Date(guess)) * 60_000);
}

// The day after a YYYY-MM-DD date, as YYYY-MM-DD
function nextDay(text) {
  const [y, m, d] = text.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

// Req 124: a MongoDB range for an inclusive from/to pair of Cairo days. Either end may be missing.
// Returns null when neither is given.
export function buildDateRange(from, to) {
  const range = {};
  if (from) range.$gte = cairoDayStart(from);
  if (to) range.$lt = cairoDayStart(nextDay(to)); // the whole "to" day is included
  return Object.keys(range).length ? range : null;
}
