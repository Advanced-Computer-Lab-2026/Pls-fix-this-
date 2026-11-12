// Req 43: advising students' slot-change requests. An Advisor sees the requests of the advising
// students assigned to them; a Coordinator sees every advising student's request. The server decides
// who sees what; this page only shows the list. The status and term filters live in the URL.
import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { useSession } from '../../session/SessionContext.jsx';
import { useQueryState } from '../../hooks/useQueryState.js';
import { usePagedRows } from '../../hooks/usePagedRows.js';
import { DataTable, Field, StatusBadge } from '../../components/ui';

const STATUS_TONES = { Pending: 'warning', Approved: 'success', Rejected: 'danger', Withdrawn: 'neutral' };
const STATUS_OPTIONS = [
  { value: '', label: 'Any status' },
  ...Object.keys(STATUS_TONES).map((status) => ({ value: status, label: status })),
];

// "Tutorial 3 · Sun 10:00-11:30 · C7.203", or a note when the slot was deleted since
function slotText(slot) {
  if (slot.removed) return 'Slot no longer exists';
  return `${slot.type} ${slot.groupNumber} · ${slot.day} ${slot.startTime}-${slot.endTime} · ${slot.room}`;
}

const columns = [
  {
    key: 'student',
    header: 'Student',
    render: (request) => (
      <span>
        {request.student.fullName ?? '—'} <span className="muted tabular">{request.student.studentId}</span>
      </span>
    ),
  },
  {
    key: 'course',
    header: 'Course',
    render: (request) =>
      request.course ? (
        <span>
          <span className="tabular">{request.course.code}</span> {request.course.name}
        </span>
      ) : (
        '—'
      ),
  },
  { key: 'componentType', header: 'Component' },
  { key: 'currentSlot', header: 'Current slot', render: (request) => slotText(request.currentSlot) },
  { key: 'preferenceNote', header: 'Preference', render: (request) => request.preferenceNote || '—' },
  {
    key: 'status',
    header: 'Status',
    render: (request) => <StatusBadge status={request.status} tone={STATUS_TONES[request.status]} testId="slot-changes-status" />,
  },
  { key: 'createdAt', header: 'Submitted', render: (request) => formatDateTime(request.createdAt) },
];

export function SlotChangeRequestsPage() {
  const { user } = useSession();
  const [query, setQuery] = useQueryState();
  const [requests, setRequests] = useState([]);
  const [terms, setTerms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestId = useRef(0);
  const { status, termId } = query;

  // The terms for the filter (any logged-in user may read them); the list works without them
  useEffect(() => {
    api
      .get('/academic-terms')
      .then(({ terms: all }) => setTerms(all))
      .catch(() => setTerms([]));
  }, []);

  useEffect(() => {
    const id = ++requestId.current;
    setLoading(true);
    setError('');
    api
      .get('/slot-change-requests', { status, termId })
      .then((data) => id === requestId.current && setRequests(data.requests))
      .catch((err) => {
        if (id !== requestId.current) return;
        setRequests([]);
        setError(err.message);
      })
      .finally(() => id === requestId.current && setLoading(false));
  }, [status, termId]);

  const { pageRows, pagination } = usePagedRows(requests, query.page);
  const isCoordinator = user.role === 'coordinator';
  const count = `${requests.length} ${requests.length === 1 ? 'request' : 'requests'}${status ? ` (${status})` : ''}`;

  return (
    <div className="page" data-testid="slot-changes-page">
      <header className="page-header">
        <div>
          <h1>Slot-change requests</h1>
          <p data-testid="slot-changes-count">
            {loading
              ? isCoordinator
                ? "Every advising student's requests to change a lecture, tutorial or lab slot."
                : 'Requests from the advising students assigned to you to change a lecture, tutorial or lab slot.'
              : count}
          </p>
        </div>
      </header>

      <div className="row">
        <Field
          as="select"
          label="Status"
          options={STATUS_OPTIONS}
          value={status ?? ''}
          onChange={(event) => setQuery({ status: event.target.value })}
          testId="slot-changes-status-filter"
        />
        <Field
          as="select"
          label="Term"
          options={[{ value: '', label: 'All terms' }, ...terms.map((term) => ({ value: term._id, label: term.name }))]}
          value={termId ?? ''}
          onChange={(event) => setQuery({ termId: event.target.value })}
          testId="slot-changes-term-filter"
        />
      </div>

      {error && (
        <p role="alert" className="notice notice-danger" data-testid="slot-changes-error">
          {error}
        </p>
      )}

      <DataTable
        columns={columns}
        rows={pageRows}
        rowKey="requestId"
        loading={loading}
        pagination={pagination}
        onPageChange={(page) => setQuery({ page })}
        emptyMessage={
          isCoordinator
            ? 'No slot-change requests match these filters.'
            : 'No slot-change requests from your advising students match these filters.'
        }
        caption="Slot-change requests"
        testId="slot-changes"
      />
    </div>
  );
}
