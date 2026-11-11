import './StatusBadge.css';

// Every workflow status (normal and advising lists) and account status maps to one tone.
// Statuses are read-only everywhere: this is a label, never a control.
const TONES = {
  // Normal students
  'Schedule Not Assigned': 'neutral',
  'Schedule Assigned': 'success',
  'Swap Request Open': 'warning',
  'Swap Completed': 'success',
  'Swap Withdrawn': 'neutral',
  'Swap Expired': 'neutral',
  // Advising students
  'Not Started': 'neutral',
  Draft: 'info',
  'Ready for Student Review': 'info',
  'Change Request Pending': 'warning',
  'Pending Approval': 'warning',
  'Awaiting Payment Choice': 'warning',
  'Deferred to Next Installment': 'progress',
  'Ready to Process': 'progress',
  Processed: 'success',
  Reopened: 'info',
  // Financial & settlement statuses
  'Awaiting Payment Choice': 'warning',
  'Awaiting Payment': 'warning',
  Paid: 'success',
  Deferred: 'progress',
  Refunded: 'neutral',
  'Deferred Cancelled': 'danger',
  Pending: 'warning',
  Failed: 'danger',
  Cancelled: 'neutral',
  Billed: 'success',
  // Accounts
  Active: 'success',
  Inactive: 'danger',
};

export function StatusBadge({ status, tone, testId }) {
  if (!status) return <span className="muted">—</span>;
  const resolved = tone ?? TONES[status] ?? 'neutral';
  return (
    <span className={`badge badge-${resolved}`} data-testid={testId} data-status={status}>
      {status}
    </span>
  );
}
