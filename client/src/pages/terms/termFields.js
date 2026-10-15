// What the terms screens know about a term: its fields, in form order, and how a phase is shown.
// Pure data and helpers, no React.

export const SEASONS = ['Winter', 'Spring', 'Summer Round 1', 'Summer Round 2'];

// The computed phase of a term (the server sends it; it is never stored)
export const PHASES = {
  registration: { label: 'Registration open', tone: 'warning' },
  ongoing: { label: 'Ongoing', tone: 'success' },
  upcoming: { label: 'Upcoming', tone: 'info' },
  ended: { label: 'Ended', tone: 'neutral' },
};

// The date fields, grouped the way the form shows them
export const DATE_GROUPS = [
  {
    title: 'Term',
    fields: [
      { key: 'startDate', label: 'Term starts' },
      { key: 'endDate', label: 'Term ends' },
    ],
  },
  {
    title: 'Teaching',
    fields: [
      { key: 'teachingStartDate', label: 'Teaching starts' },
      { key: 'teachingEndDate', label: 'Teaching ends' },
    ],
  },
  {
    title: 'Registration',
    fields: [
      { key: 'registrationStartDate', label: 'Registration opens' },
      { key: 'registrationEndDate', label: 'Registration closes' },
    ],
  },
  {
    title: 'Deadlines',
    fields: [
      { key: 'advisingDeadline', label: 'Advising deadline', hint: 'Advising students cannot submit preferences or requests after it.' },
      { key: 'swapDeadline', label: 'Swap deadline', hint: 'Normal students cannot swap their whole schedule after it.' },
    ],
  },
];

export const DATE_KEYS = DATE_GROUPS.flatMap((group) => group.fields.map((field) => field.key));
export const FIELD_KEYS = ['academicYear', 'season', ...DATE_KEYS];

export const EMPTY_TERM = Object.fromEntries(FIELD_KEYS.map((key) => [key, key === 'season' ? 'Winter' : '']));

// A stored term as form values: dates become the yyyy-mm-dd text a date input holds
export function toFormValues(term) {
  const values = { academicYear: term.academicYear, season: term.season };
  for (const key of DATE_KEYS) values[key] = term[key] ? String(term[key]).slice(0, 10) : '';
  return values;
}

// Only what the administrator changed, for PATCH
export function changedFields(values, original) {
  return Object.fromEntries(FIELD_KEYS.filter((key) => values[key] !== original[key]).map((key) => [key, values[key]]));
}

// The server answers several broken rules in one message, separated by commas. Each one that
// starts with a field's name ("advisingDeadline must not be after teachingEndDate") is shown next
// to that field; the rest ("teaching period must be within the term") go above the form.
export function splitServerErrors(message) {
  const byField = {};
  const general = [];
  for (const part of String(message).split(', ')) {
    const key = part.match(/^"?([A-Za-z]+)"?\s/)?.[1];
    if (FIELD_KEYS.includes(key) && !byField[key]) byField[key] = part.replace(/"/g, '');
    else general.push(part);
  }
  return { byField, general };
}

// ---------- checks while typing ----------
// The same rules as server/src/modules/academicTerms/academicTerms.rules.js, worded for the form
// and attached to the field to fix. A rule is only checked once every date it compares is filled,
// so an empty form is not covered in red. The server still checks everything on save.

const DAY_MS = 24 * 3600 * 1000;
// Date inputs hold yyyy-mm-dd, which Date reads as UTC midnight: compare and format in UTC too
const at = (value) => (value ? new Date(`${value}T00:00:00Z`).getTime() : NaN);
const longDate = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const dateText = (value) => (Number.isNaN(at(value)) ? '' : longDate.format(at(value)));

export const termName = (values) => (values.season && /^\d{4}\/\d{4}$/.test(values.academicYear) ? `${values.season} ${values.academicYear}` : '');

const SUMMER_MONTH = { 'Summer Round 1': 6, 'Summer Round 2': 7 }; // 0-based: July, August

// { field: message } for every broken rule whose dates are filled in. terms: the existing ones, to
// catch a second term for the same season and year (ownId: the term being edited).
export function termProblems(values, terms = [], ownId = null) {
  const problems = {};
  const add = (key, message) => {
    if (!problems[key]) problems[key] = message;
  };
  const t = (key) => at(values[key]);
  const both = (a, b) => !Number.isNaN(t(a)) && !Number.isNaN(t(b));

  const year = values.academicYear.trim();
  if (year) {
    const [first, second] = year.split('/').map(Number);
    if (!/^\d{4}\/\d{4}$/.test(year)) add('academicYear', 'Write it as two years, like 2026/2027.');
    else if (second !== first + 1) add('academicYear', `The second year must follow the first: ${first}/${first + 1}.`);
    else if (terms.some((term) => term._id !== ownId && term.academicYear === year && term.season === values.season)) {
      add('season', `${values.season} ${year} already exists.`);
    }
  }

  if (both('startDate', 'endDate') && !(t('startDate') < t('endDate'))) add('endDate', 'Must be after the term starts.');
  if (both('teachingStartDate', 'teachingEndDate') && !(t('teachingStartDate') < t('teachingEndDate'))) add('teachingEndDate', 'Must be after teaching starts.');
  if (both('startDate', 'teachingStartDate') && t('teachingStartDate') < t('startDate')) add('teachingStartDate', 'Teaching cannot start before the term does.');
  if (both('teachingEndDate', 'endDate') && t('teachingEndDate') > t('endDate')) add('teachingEndDate', 'Teaching must end by the time the term ends.');
  if (both('registrationStartDate', 'registrationEndDate') && !(t('registrationStartDate') < t('registrationEndDate'))) add('registrationEndDate', 'Must be after registration opens.');
  if (both('registrationEndDate', 'endDate') && t('registrationEndDate') > t('endDate')) add('registrationEndDate', 'Registration must close by the end of the term.');
  if (both('advisingDeadline', 'teachingEndDate') && t('advisingDeadline') > t('teachingEndDate')) add('advisingDeadline', 'Must be on or before the last teaching day.');
  if (both('swapDeadline', 'teachingEndDate') && t('swapDeadline') > t('teachingEndDate')) add('swapDeadline', 'Must be on or before the last teaching day.');

  // The season decides the calendar year the term starts in (and the month, for summer rounds)
  const [firstYear, secondYear] = year.split('/').map(Number);
  if (!Number.isNaN(t('startDate')) && /^\d{4}\/\d{4}$/.test(year)) {
    const start = new Date(t('startDate'));
    const expected = values.season === 'Winter' ? firstYear : secondYear;
    if (start.getUTCFullYear() !== expected) add('startDate', `${values.season} ${year} must start in ${expected}.`);
    else if (values.season in SUMMER_MONTH && start.getUTCMonth() !== SUMMER_MONTH[values.season]) {
      add('startDate', `${values.season} must start in ${SUMMER_MONTH[values.season] === 6 ? 'July' : 'August'}.`);
    }
  }
  if (values.season in SUMMER_MONTH && both('startDate', 'endDate')) {
    const days = (t('endDate') - t('startDate')) / DAY_MS;
    if (days < 21 || days > 35) add('endDate', 'A summer round lasts 3 to 5 weeks.');
  }
  return problems;
}

// "2026" typed into the year becomes "2026/2027"
export function completeAcademicYear(value) {
  const year = value.trim();
  return /^\d{4}$/.test(year) ? `${year}/${Number(year) + 1}` : value;
}

// A term's dates moved by whole years (29 Feb lands on 28 Feb), as form values
function shiftYears(value, years) {
  if (!value) return '';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
  const shifted = new Date(Date.UTC(date.getUTCFullYear() + years, date.getUTCMonth(), Math.min(date.getUTCDate(), date.getUTCMonth() === 1 ? 28 : 31)));
  return shifted.toISOString().slice(0, 10);
}

// "Start from an earlier term": the same season, in the first academic year after the source that
// has no such term yet, with every date moved by the same number of years
export function copyOf(source, terms) {
  const sourceFirst = Number(source.academicYear.split('/')[0]);
  let first = sourceFirst + 1;
  while (terms.some((term) => term.season === source.season && term.academicYear === `${first}/${first + 1}`)) first += 1;
  const years = first - sourceFirst;
  return {
    academicYear: `${first}/${first + 1}`,
    season: source.season,
    ...Object.fromEntries(DATE_KEYS.map((key) => [key, shiftYears(source[key], years)])),
  };
}

const EVENT_LABELS = {
  startDate: 'Term starts',
  registrationStartDate: 'Registration opens',
  teachingStartDate: 'Teaching starts',
  registrationEndDate: 'Registration closes',
  advisingDeadline: 'Advising deadline',
  swapDeadline: 'Swap deadline',
  teachingEndDate: 'Last teaching day',
  endDate: 'Term ends',
};

// The filled-in dates in calendar order, for the summary beside the form
export function calendarOf(values) {
  return DATE_KEYS.filter((key) => !Number.isNaN(at(values[key])))
    .map((key) => ({ key, label: EVENT_LABELS[key], value: values[key], time: at(values[key]) }))
    .sort((a, b) => a.time - b.time || DATE_KEYS.indexOf(a.key) - DATE_KEYS.indexOf(b.key));
}

// Whole weeks between two filled dates, else null
export function weeksBetween(from, to) {
  const span = at(to) - at(from);
  return Number.isNaN(span) || span <= 0 ? null : Math.round(span / (7 * DAY_MS));
}

// How many years every date must move for the term to start in the calendar year its season and
// academic year call for (Winter: the first year; the others: the second). 0 when it already does
// or the year or start date is not filled in yet.
export function yearsOff(values) {
  if (!/^\d{4}\/\d{4}$/.test(values.academicYear) || !values.startDate) return 0;
  const [first, second] = values.academicYear.split('/').map(Number);
  const expected = values.season === 'Winter' ? first : second;
  return expected - Number(values.startDate.slice(0, 4));
}

// Every filled date moved by the same number of years
export function shiftDates(values, years) {
  return { ...values, ...Object.fromEntries(DATE_KEYS.map((key) => [key, shiftYears(values[key], years)])) };
}
