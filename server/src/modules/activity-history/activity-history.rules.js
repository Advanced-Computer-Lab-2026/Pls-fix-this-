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

// Req 125: longest search text accepted
export const MAX_SEARCH_LENGTH = 100;
// Req 126: most entries one export may hold
export const EXPORT_LIMIT = 5000;
export const EXPORT_FORMATS = ['pdf', 'csv'];

// "08/11/2026, 14:30" in Cairo time
export function formatCairoDateTime(date) {
  return new Date(date).toLocaleString('en-GB', {
    timeZone: TIME_ZONE, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

const ACTION_LABELS = { processed: 'Processed', reopened: 'Reopened' };

// Req 126: the columns of an export, in order. Widths are PDF points and add up to 742,
// the printable width of a landscape A4 page with the shared PDF utility's margins.
export const EXPORT_COLUMNS = [
  // Req 123's order and names, the same as the table on screen
  { header: 'Student ID', key: 'studentId', width: 58 },
  { header: 'Action', key: 'action', width: 55 },
  { header: 'Schedule version', key: 'scheduleVersion', width: 42 },
  { header: 'Full name', key: 'staffName', width: 135 },
  { header: 'GUC email', key: 'staffEmail', width: 160 },
  { header: 'Role', key: 'staffRole', width: 62 },
  { header: 'Date and time', key: 'occurredAt', width: 90 },
  { header: 'Reopening reason', key: 'reopenReason', width: 140 },
];

// Req 126: one flat line per displayed history row
export function toExportLine(row) {
  return {
    occurredAt: formatCairoDateTime(row.occurredAt),
    studentId: row.studentId,
    action: ACTION_LABELS[row.action] ?? row.action,
    scheduleVersion: row.scheduleVersion,
    staffName: row.staff.fullName,
    staffEmail: row.staff.gucEmail,
    staffRole: row.staff.role,
    reopenReason: row.reopenReason ?? '',
  };
}

// Req 126: the search and filters the export was made with, as label/value pairs
export function describeCriteria({ search, action, from, to } = {}) {
  return [
    ['Search', search?.trim() || 'None'],
    ['Action', ACTION_LABELS[action] ?? 'All'],
    ['From', from || 'Any date'],
    ['To', to || 'Any date'],
  ];
}

// Req 124: a MongoDB range for an inclusive from/to pair of Cairo days. Either end may be missing.
// Returns null when neither is given.
export function buildDateRange(from, to) {
  const range = {};
  if (from) range.$gte = cairoDayStart(from);
  if (to) range.$lt = cairoDayStart(nextDay(to)); // the whole "to" day is included
  return Object.keys(range).length ? range : null;
}