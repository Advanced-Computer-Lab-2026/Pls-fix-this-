import { Icon } from './Icon.jsx';
import { Badge } from './Panel.jsx';
import './Details.css';

// Label / value pairs of one record (a student's facts, a course's details).
//   items: [{ label, value, wide? }] — empty values show "—"; falsy items are skipped
export function DescriptionList({ items, columns = 3 }) {
  return (
    <dl className="details" style={{ '--details-columns': columns }}>
      {items.filter(Boolean).map((item) => (
        <div key={item.label} className={`details-item${item.wide ? ' is-wide' : ''}`}>
          <dt>{item.label}</dt>
          <dd>{item.value === null || item.value === undefined || item.value === '' ? '—' : item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

// An inline message inside a screen (§16 feedback: status, warning, error).
// tone: info | success | warning | danger
const NOTICE_ICONS = { info: 'info', success: 'check', warning: 'alert', danger: 'alert' };
export function Notice({ tone = 'info', title, children, action }) {
  return (
    <div className={`notice notice-${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon name={NOTICE_ICONS[tone]} size={18} className="notice-icon" />
      <div className="notice-body">
        {title && <p className="notice-title">{title}</p>}
        {children && <div className="notice-text">{children}</div>}
      </div>
      {action && <div className="notice-action">{action}</div>}
    </div>
  );
}

// Every status in the system maps to one tone, so a status always looks the same wherever it shows
const STATUS_TONES = {
  // Requests
  Pending: 'warning',
  Approved: 'success',
  Rejected: 'danger',
  Withdrawn: 'neutral',
  Cancelled: 'neutral',
  Open: 'accent',
  Completed: 'success',
  Expired: 'neutral',
  // Schedules and workflow
  Draft: 'neutral',
  'Ready for Student Review': 'accent',
  Processed: 'success',
  Reopened: 'warning',
  'Not Started': 'neutral',
  'Schedule Not Assigned': 'neutral',
  'Schedule Assigned': 'success',
  'Swap Request Open': 'warning',
  'Swap Completed': 'success',
  'Change Request Pending': 'warning',
  'Pending Approval': 'warning',
  'Awaiting Payment Choice': 'warning',
  'Ready to Process': 'accent',
  // Offerings, groups and accounts
  draft: 'neutral',
  published: 'success',
  Published: 'success',
  Active: 'success',
  Inactive: 'danger',
  // Money
  Paid: 'success',
  Deferred: 'accent',
  Failed: 'danger',
  Refunded: 'neutral',
  // Team 1: financial & settlement statuses
  'Awaiting Payment': 'warning',
  'Deferred Cancelled': 'danger',
  Billed: 'success',
};

export const statusTone = (status) => STATUS_TONES[status] ?? 'neutral';

export function StatusBadge({ status, label, tone }) {
  if (!status) return <span className="text-secondary">—</span>;
  return <Badge tone={tone ?? statusTone(status)}>{label ?? status}</Badge>;
}
