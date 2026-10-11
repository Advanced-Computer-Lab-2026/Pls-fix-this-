// Display helpers for the student screens. Pure: API values in, labels out.

export const STUDENT_TYPE_LABELS = { normal: 'Normal', advising: 'Advising' };
export const STANDING_LABELS = { good_standing: 'Good standing', probation: 'Probation' };
export const ACCOUNT_LABELS = { active: 'Active', inactive: 'Inactive' };

// The eight list filters (req 8), in the order the panel shows them
export const FILTER_KEYS = [
  'studentType',
  'advisor',
  'major',
  'currentSemester',
  'academicStanding',
  'workflowStatus',
  'blockingStep',
  'accountStatus',
];

const label = (labels, value) => labels[value] ?? value ?? '—';
export const studentTypeLabel = (value) => label(STUDENT_TYPE_LABELS, value);
export const standingLabel = (value) => label(STANDING_LABELS, value);
export const accountLabel = (value) => label(ACCOUNT_LABELS, value);

// Dates are formatted by the shared helpers; re-exported so the student screens import from one place
export { formatDate, formatDateTime } from '../../lib/format.js';

// Workflow statuses for the chosen student type; both lists when no type is chosen
export function workflowStatusesFor(options, studentType) {
  const lists = options?.workflowStatuses ?? {};
  if (studentType && lists[studentType]) return lists[studentType];
  return [...(lists.normal ?? []), ...(lists.advising ?? [])];
}

const toOptions = (values = [], labelOf = (v) => v) => values.map((v) => ({ value: String(v), label: labelOf(v) }));

// FilterPanel definitions from GET /students/filter-options
export function buildFilterDefinitions(options, studentType) {
  if (!options) return [];
  return [
    { key: 'studentType', label: 'Student type', options: toOptions(options.studentTypes, studentTypeLabel) },
    {
      key: 'advisor',
      label: 'Advisor',
      options: (options.advisors ?? []).map((a) => ({ value: String(a.id), label: a.fullName })),
    },
    { key: 'major', label: 'Major', options: toOptions(options.majors) },
    { key: 'currentSemester', label: 'Semester', options: toOptions(options.semesters, (s) => `Semester ${s}`) },
    { key: 'academicStanding', label: 'Academic standing', options: toOptions(options.academicStandings, standingLabel) },
    { key: 'workflowStatus', label: 'Workflow status', options: toOptions(workflowStatusesFor(options, studentType)) },
    { key: 'blockingStep', label: 'Blocking step', options: toOptions(options.blockingSteps) },
    { key: 'accountStatus', label: 'Account status', options: toOptions(options.accountStatuses, accountLabel) },
  ];
}
