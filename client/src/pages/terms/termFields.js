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
