// Display helpers for the mandatory-course removal screens (reqs 64-68). Pure: API values in, labels out.

export const REASON_LABELS = {
  first_makeup: 'Eligible for a first makeup',
  second_makeup: 'Eligible for a second makeup',
  over_157_hours: 'Deferral: more than 157 completed hours',
  restricted_pair: 'Deferral: restricted CS, Math or Physics pair',
};

export const STATUS_TONES = { Pending: 'warning', Approved: 'success', Rejected: 'danger' };
export const REMOVAL_STATUSES = Object.keys(STATUS_TONES);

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
