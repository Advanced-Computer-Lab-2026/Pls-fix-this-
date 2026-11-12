// Display helpers for the mandatory-course removal screens (reqs 64-68). Pure: API values in, labels out.

export const REASON_LABELS = {
  first_makeup: 'Eligible for a first makeup',
  second_makeup: 'Eligible for a second makeup',
  over_157_hours: 'Deferral: more than 157 completed hours',
  restricted_pair: 'Deferral: restricted CS, Math or Physics pair',
};

// What the Advisor reads under each reason in the request form
export const REASON_HINTS = {
  first_makeup: 'The latest attempt is a failed regular exam (F or FF). Every student gets a first makeup.',
  second_makeup:
    'The latest attempt is a failed first makeup (F or FF), and the student has only one or two failed courses.',
  over_157_hours: 'The student has completed more than 157 credit hours.',
  restricted_pair: 'The course cannot be taken in the same term as another CS, Math or Physics course still to take.',
};

export const STATUS_TONES = { Pending: 'warning', Approved: 'success', Rejected: 'danger' };
export const REMOVAL_STATUSES = Object.keys(STATUS_TONES);

// CS (CSEN, CSIS), Math and Physics courses: the only ones a restricted pair can use
export const isRestrictedPairCourse = (code) => /^(CSEN|CSIS|MATH|PHYS)/.test(String(code).trim().split(/\s+/)[0]);

export const reasonLabel = (value) => REASON_LABELS[value] ?? value;

// The list filters (req 67) kept in the URL; from and to are YYYY-MM-DD
export const FILTER_KEYS = ['advisor', 'status'];
export const DATE_KEYS = ['from', 'to'];

export function buildFilterDefinitions(advisors = []) {
  return [
    {
      key: 'advisor',
      label: 'Advisor',
      options: advisors.map((a) => ({ value: String(a.id), label: a.fullName })),
    },
    { key: 'status', label: 'Status', options: REMOVAL_STATUSES.map((s) => ({ value: s, label: s })) },
  ];
}

export { formatDateTime } from '../../lib/format.js';
