// Reqs 43-46: advising students' slot-change requests; a row opens the request (req 46). An Advisor sees the requests of the advising
// students assigned to them; a Coordinator sees every advising student's request. The server decides
// who sees what. Req 44: search by student ID, student name or course code. Req 45: filter by status,
// Advisor (Coordinators only: an Advisor only has their own students), course and submission date.
// Search and filters live in the URL, so Back and reload keep them.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { useSession } from '../../session/SessionContext.jsx';
import { useQueryState } from '../../hooks/useQueryState.js';
import { usePagedRows } from '../../hooks/usePagedRows.js';
import { DataTable, Field, FilterPanel, SearchBar, StatusBadge } from '../../components/ui';
import { STATUS_TONES, slotText } from './slotChangeFormat.js';
import './slotChanges.css';

// The select filters (in the filter panel) and the date range; all are sent to the server as they are
const FILTER_KEYS = ['status', 'termId', 'advisorId', 'courseCode'];
const DATE_KEYS = ['from', 'to'];

// The filter panel's selects. The Advisor filter is for Coordinators only.
function buildFilterDefinitions({ terms, advisors, courses, isCoordinator }) {
  return [
    { key: 'status', label: 'Status', options: Object.keys(STATUS_TONES).map((s) => ({ value: s, label: s })) },
    { key: 'termId', label: 'Term', options: terms.map((t) => ({ value: t._id, label: t.name })) },
    ...(isCoordinator
      ? [{ key: 'advisorId', label: 'Advisor', options: advisors.map((a) => ({ value: a.id, label: a.fullName })) }]
      : []),
    { key: 'courseCode', label: 'Course', options: courses.map((c) => ({ value: c.code, label: `${c.code} ${c.name}` })) },
  ];
}

function buildColumns(isCoordinator) {
  return [
    {
      key: 'student',
      header: 'Student',
      render: (request) => (
        <span>
          {request.student.fullName ?? '—'} <span className="muted tabular">{request.student.studentId}</span>
        </span>
      ),
    },
    // Coordinators see every Advisor's students, so they also see whose student it is
    ...(isCoordinator
      ? [{ key: 'advisor', header: 'Advisor', render: (request) => request.student.advisor?.fullName ?? '—' }]
      : []),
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
}

export function SlotChangeRequestsPage() {
  const { user } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery, clearQuery] = useQueryState();
  const [requests, setRequests] = useState([]);
  const [terms, setTerms] = useState([]);
  const [advisors, setAdvisors] = useState([]);
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestId = useRef(0);
  const isCoordinator = user.role === 'coordinator';

  // The filters' choices; the list works without them, so a failure just leaves a filter empty
  useEffect(() => {
    api.get('/academic-terms').then((data) => setTerms(data.terms ?? [])).catch(() => setTerms([]));
    api.get('/courses').then((data) => setCourses(data.courses ?? [])).catch(() => setCourses([]));
    if (isCoordinator) {
      api.get('/advising/advisors').then((data) => setAdvisors(data.advisors ?? [])).catch(() => setAdvisors([]));
    }
  }, [isCoordinator]);

  // Only the search and filters go to the server; the page is applied here
  const criteria = useMemo(() => {
    const params = {};
    for (const key of ['search', ...FILTER_KEYS, ...DATE_KEYS]) if (query[key]) params[key] = query[key];
    return params;
  }, [query]);
  const criteriaKey = JSON.stringify(criteria);

  // Only the newest request may update the table, so a slow answer to an older search can't replace a newer one
  useEffect(() => {
    const id = ++requestId.current;
    setLoading(true);
    setError('');
    api
      .get('/slot-change-requests', JSON.parse(criteriaKey))
      .then((data) => id === requestId.current && setRequests(data.requests))
      .catch((err) => {
        if (id !== requestId.current) return;
        setRequests([]);
        setError(err.message);
      })
      .finally(() => id === requestId.current && setLoading(false));
  }, [criteriaKey]);

  const { pageRows, pagination } = usePagedRows(requests, query.page);
  const definitions = useMemo(
    () => buildFilterDefinitions({ terms, advisors, courses, isCoordinator }),
    [terms, advisors, courses, isCoordinator]
  );
  const columns = useMemo(() => buildColumns(isCoordinator), [isCoordinator]);
  const filterValues = Object.fromEntries(FILTER_KEYS.map((key) => [key, query[key] ?? '']));
  const hasCriteria = Object.keys(criteria).length > 0;
  const hasDates = DATE_KEYS.some((key) => query[key]);
  const count = `${requests.length} ${requests.length === 1 ? 'request' : 'requests'}${hasCriteria ? ' match' : ''}`;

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

      <div className="list-tools">
        {/* Req 44 */}
        <SearchBar
          value={query.search ?? ''}
          onChange={(value) => setQuery({ search: value })}
          placeholder="Search by student ID, student name or course code"
          testId="slot-changes-search"
        />
        {/* Req 45 */}
        <FilterPanel
          definitions={definitions}
          values={filterValues}
          onChange={(key, value) => setQuery({ [key]: value })}
          onClearAll={() => clearQuery([...FILTER_KEYS, ...DATE_KEYS, 'search'])}
          testId="slot-changes-filters"
        />
        <div className="slot-change-dates" role="group" aria-label="Submission date">
          <Field
            label="Submitted from"
            type="date"
            value={query.from ?? ''}
            max={query.to || undefined}
            onChange={(event) => setQuery({ from: event.target.value })}
            testId="slot-changes-from"
          />
          <Field
            label="Submitted to"
            type="date"
            value={query.to ?? ''}
            min={query.from || undefined}
            onChange={(event) => setQuery({ to: event.target.value })}
            testId="slot-changes-to"
          />
          {hasDates && (
            <button
              type="button"
              className="slot-change-link"
              onClick={() => clearQuery(DATE_KEYS)}
              data-testid="slot-changes-dates-clear"
            >
              Clear dates
            </button>
          )}
        </div>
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
        // Req 46: a row opens the request; its page's Back returns here with the same search and filters
        onRowClick={(request) =>
          navigate(`/slot-change-requests/${request.requestId}`, { state: { fromList: location.search } })
        }
        emptyMessage={
          hasCriteria
            ? 'No slot-change requests match this search and these filters.'
            : isCoordinator
              ? 'No slot-change requests yet.'
              : 'No slot-change requests from your advising students yet.'
        }
        caption="Slot-change requests"
        testId="slot-changes"
      />
    </div>
  );
}
