// What the terms screens know about a term: its fields in form order, and how a phase is shown.

export const SEASONS = ['Winter', 'Spring', 'Summer Round 1', 'Summer Round 2'];

// The computed phase (the server sends it; it is never stored)
export const PHASES = {
  registration: { label: 'Registration open', tone: 'warning' },
  ongoing: { label: 'Ongoing', tone: 'success' },
  upcoming: { label: 'Upcoming', tone: 'accent' },
  ended: { label: 'Ended', tone: 'neutral' },
};

export const DATE_GROUPS = [
  {
    title: 'Term',
    text: 'When the term starts and ends.',
    fields: [
      { key: 'startDate', label: 'Term starts' },
      { key: 'endDate', label: 'Term ends' },
    ],
  },
  {
    title: 'Teaching',
    text: 'The weeks with classes, inside the term.',
    fields: [
      { key: 'teachingStartDate', label: 'Teaching starts' },
      { key: 'teachingEndDate', label: 'Teaching ends' },
    ],
  },
  {
    title: 'Registration',
    text: 'When students can register.',
    fields: [
      { key: 'registrationStartDate', label: 'Registration opens' },
      { key: 'registrationEndDate', label: 'Registration closes' },
    ],
  },
  {
    title: 'Deadlines',
    text: 'Requests are refused after these dates.',
    fields: [
      { key: 'advisingDeadline', label: 'Advising deadline', hint: 'Last day for advising preferences and requests.' },
      { key: 'swapDeadline', label: 'Swap deadline', hint: 'Last day for normal students to swap schedules.' },
    ],
  },
];

export const DATE_KEYS = DATE_GROUPS.flatMap((g) => g.fields.map((f) => f.key));
export const FIELD_KEYS = ['academicYear', 'season', ...DATE_KEYS];
export const EMPTY_TERM = Object.fromEntries(FIELD_KEYS.map((key) => [key, key === 'season' ? 'Winter' : '']));
