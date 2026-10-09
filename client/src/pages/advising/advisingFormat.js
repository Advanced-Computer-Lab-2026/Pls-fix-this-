// Display helpers for the advising screens. Pure: API values in, labels out.

export const REASON_LABELS = {
  probation: 'Probation',
  failed_courses: 'Failed courses',
  unattended_courses: 'Unattended courses',
  undeclared_major: 'Undeclared major',
  transfer: 'Transfer',
};

export const PENDING_TYPE_LABELS = {
  slot_change: 'Slot change',
  mandatory_removal: 'Mandatory removal',
  extra_hours: 'Extra hours',
  exit_exam: 'Exit exam',
  graduation_plan: 'Graduation plan',
};

// The advising workflow statuses (server: student_list/constants/workflowStatus.js)
export const ADVISING_STATUSES = [
  'Not Started',
  'Draft',
  'Ready for Student Review',
  'Change Request Pending',
  'Pending Approval',
  'Awaiting Payment Choice',
  'Deferred to Next Installment',
  'Ready to Process',
  'Processed',
  'Reopened',
];

export const MAJORS = ['CSEN', 'DMET'];

// The list filters (req 52), in the order the panel shows them. Keys are the API's query params.
export const FILTER_KEYS = ['advisor', 'major', 'reason', 'status', 'pendingType'];

const label = (labels, value) => labels[value] ?? value;
export const reasonLabel = (value) => label(REASON_LABELS, value);
export const pendingTypeLabel = (value) => label(PENDING_TYPE_LABELS, value);
export const listLabel = (values, labelOf) => (values?.length ? values.map(labelOf).join(', ') : '—');

export { standingLabel, formatDateTime } from '../students/studentFormat.js';

const fromLabels = (labels) => Object.entries(labels).map(([value, text]) => ({ value, label: text }));
const fromValues = (values) => values.map((value) => ({ value, label: value }));

// FilterPanel definitions; advisors come from GET /advising/advisors. The logged-in advisor is
// always a choice (marked "me"), so the "My assigned students" chip reads as a name, not an id.
export function buildFilterDefinitions(advisors = [], me = null) {
  const advisorOptions = advisors.map((a) => ({
    value: String(a.id),
    label: me && String(a.id) === me.id ? `${a.fullName} (me)` : a.fullName,
  }));
  if (me && !advisorOptions.some((option) => option.value === me.id)) {
    advisorOptions.unshift({ value: me.id, label: `${me.name} (me)` });
  }
  return [
    { key: 'advisor', label: 'Advisor', options: advisorOptions },
    { key: 'major', label: 'Major', options: fromValues(MAJORS) },
    { key: 'reason', label: 'Advising reason', options: fromLabels(REASON_LABELS) },
    { key: 'status', label: 'Schedule status', options: fromValues(ADVISING_STATUSES) },
    { key: 'pendingType', label: 'Pending request', options: fromLabels(PENDING_TYPE_LABELS) },
  ];
}
