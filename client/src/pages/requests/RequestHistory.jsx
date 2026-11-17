// Status and decision history of a request (req 95 extra hours, req 115 exit exams), oldest first.
// Staff are shown by name and role only, as students see it too.
//   entries: [{ status, label?, at, by: { fullName, role } | null, note }]
import { useLoad } from '../../hooks/useLoad.js';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { Dialog, Notice, Skeleton, StatusBadge } from '../../components/ui';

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

// Req 95: one extra-hours request's history, loaded when the dialog opens (student, Advisor, Coordinator)
export function ExtraHoursHistoryDialog({ requestId, onClose }) {
  const { data, error } = useLoad(() => api.get(`/extra-hours-requests/${requestId}/history`).then((d) => d.data), [requestId]);
  return (
    <Dialog
      open
      title={data ? `${data.requestedHours} extra hours${data.term?.name ? ` · ${data.term.name}` : ''}` : 'Extra-hours request'}
      description={data ? `Now: ${data.currentStatus}` : undefined}
      onClose={onClose}
      cancelLabel="Close"
    >
      {error && <Notice tone="danger">{error.message}</Notice>}
      {!data && !error && <Skeleton width="100%" height="6rem" />}
      {data && (
        <>
          <p className="text-callout">
            {data.courses.map((c) => `${c.courseCode} (${c.creditHours}h)`).join(', ')}
          </p>
          {data.decisionNote && (
            <p className="text-callout">
              <span className="text-secondary">Coordinator’s note: </span>
              {data.decisionNote}
            </p>
          )}
          <RequestHistory entries={data.history} />
        </>
      )}
    </Dialog>
  );
}
