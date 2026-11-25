// Status and decision history of a request (req 95 extra hours, req 115 exit exams), oldest first.
// Staff are shown by name and role only, as students see it too.
//   entries: [{ status, label?, at, by: { fullName, role } | null, note }]
import { useLoad } from '../../hooks/useLoad.js';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { Icon, Notice, Skeleton, StatusBadge } from '../../components/ui';

const ROLES = { advisor: 'Advisor', coordinator: 'Coordinator', administrator: 'Administrator', student: 'Student' };

export function RequestHistory({ entries }) {
  if (!entries?.length) return <p className="text-callout text-secondary">No history yet.</p>;
  return (
    <ul className="rows text-callout">
      {entries.map((h, i) => (
        <li key={i} className="inline-between">
          <span>
            <StatusBadge status={h.label ?? h.status} />
            {h.by ? <span> {h.by.fullName}{h.by.role ? <span className="text-secondary"> ({ROLES[h.by.role] ?? h.by.role})</span> : null}</span> : null}
            {h.note ? <span className="text-secondary"> · {h.note}</span> : null}
          </span>
          <span className="text-footnote text-secondary nowrap">{formatDateTime(h.at)}</span>
        </li>
      ))}
    </ul>
  );
}

// Req 95: one extra-hours request's history, opened in place under its row (the student and their
// Advisor). Loaded when it opens.
export function ExtraHoursHistory({ requestId }) {
  const { data, error } = useLoad(() => api.get(`/extra-hours-requests/${requestId}/history`).then((d) => d.data), [requestId]);
  if (error) return <Notice tone="danger">{error.message}</Notice>;
  if (!data) return <Skeleton width="100%" height="4rem" />;
  return (
    <div className="stack-sm">
      <p className="text-callout">
        <span className="text-secondary">Now: </span>
        <StatusBadge status={data.currentStatus} />
        <span className="text-secondary"> · {data.courses.map((c) => `${c.courseCode} (${c.creditHours}h)`).join(', ')}</span>
      </p>
      {data.decisionNote && (
        <p className="text-callout">
          <span className="text-secondary">Coordinator’s note: </span>
          {data.decisionNote}
        </p>
      )}
      <RequestHistory entries={data.history} />
    </div>
  );
}

// Req 115 (and the Advisor's view): one exit-exam request's history, opened in place under its row,
// in the same shape as the extra-hours one. The request already carries everything (from /mine).
// The row above already shows the course and status, so they are not repeated here.
//   request: { reasonLabel, explanation, coordinatorResponse, history }
export function ExitExamHistory({ request }) {
  return (
    <div className="stack-sm">
      <p className="text-callout">
        <span className="text-secondary">Reason: </span>
        {request.reasonLabel}. {request.explanation}
      </p>
      {request.coordinatorResponse?.note && (
        <p className="text-callout">
          <span className="text-secondary">Coordinator’s note: </span>
          {request.coordinatorResponse.note}
        </p>
      )}
      <RequestHistory entries={request.history} />
    </div>
  );
}

// The chevron that shows a row opens in place (it turns when the row is open)
export function ExpandChevron() {
  return (
    <span className="table-chevron" aria-hidden="true">
      <Icon name="chevron-right" size={16} />
    </span>
  );
}
