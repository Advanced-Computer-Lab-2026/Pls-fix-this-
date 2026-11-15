// How student fields are shown everywhere (lists, details, profile). Pure.

export const STANDING_LABELS = { good_standing: 'Good standing', probation: 'Probation' };
export const TYPE_LABELS = { normal: 'Normal student', advising: 'Advising student' };
export const REASON_LABELS = {
  probation: 'Probation',
  failed_courses: 'Failed courses',
  unattended_courses: 'Unattended courses',
  graduation: 'Graduation',
  transfer: 'Transfer',
  other: 'Other',
};

export const standingLabel = (value) => STANDING_LABELS[value] ?? value ?? '—';
export const studentTypeLabel = (value) => TYPE_LABELS[value] ?? value ?? '—';
export const reasonLabel = (value) => REASON_LABELS[value] ?? String(value ?? '').replace(/_/g, ' ');
export const gpaText = (gpa) => (typeof gpa === 'number' ? gpa.toFixed(2) : '—');
