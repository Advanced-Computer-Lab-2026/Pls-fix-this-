// Reqs 65-67: the Coordinator's list of mandatory-course removal requests, with a search (student
// ID, course code, Advisor name or email) and filters (Advisor, status, submission date range).
// The API returns every match at once, so the table is paged here. List state lives in the URL.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { usePagedRows } from '../../hooks/usePagedRows.js';
import { DataTable, Field, FilterPanel, SearchBar, StatusBadge } from '../../components/ui';
import {
  DATE_KEYS,
  FILTER_KEYS,
  STATUS_TONES,
  buildFilterDefinitions,
  formatDateTime,
  reasonLabel,
} from './removalFormat.js';
import './removals.css';

const PAGE_SIZE = 20;

const COLUMNS = [
  { key: 'submittedAt', header: 'Submitted', render: (row) => formatDateTime(row.submittedAt) },
  {
    key: 'student',
    header: 'Student',
    render: (row) => (
      <>
        {row.student.studentId}
        <span className="removal-sub">{row.student.fullName}</span>
      </>
    ),
  },
  {
    key: 'courseCode',
    header: 'Course',
    render: (row) => (
      <>
        {row.courseCode}
        <span className="removal-sub">{row.courseName}</span>
      </>
    ),
  },
  { key: 'reason', header: 'Reason', render: (row) => <span className="removal-reason">{reasonLabel(row.reason)}</span> },
  {
    key: 'requestedBy',
    header: 'Advisor',
    render: (row) => (
      <>
        {row.requestedBy?.fullName ?? '—'}
        <span className="removal-sub">{row.requestedBy?.gucEmail}</span>
      </>
    ),
  },
  {
    key: 'status',
    header: 'Status',
    render: (row) => <StatusBadge status={row.status} tone={STATUS_TONES[row.status]} testId="removal-status" />,
  },
];

export function RemovalRequestsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery, clearQuery] = useQueryState();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [advisors, setAdvisors] = useState([]);
  const requestId = useRef(0);

  useEffect(() => {
    api
      .get('/advising/advisors')
      .then((data) => setAdvisors(data.advisors ?? []))
      .catch((err) => setError(err.message));
  }, []);

  // Only search and filters go to the server; the page is applied here. Only the newest request
  // may update the table, so a slow answer to an older search cannot replace a newer one.
  const criteria = useMemo(() => {
    const params = {};
    for (const key of ['search', ...FILTER_KEYS, ...DATE_KEYS]) if (query[key]) params[key] = query[key];
    return params;
  }, [query]);
  const criteriaKey = JSON.stringify(criteria);

  useEffect(() => {
    const id = ++requestId.current;
    setLoading(true);
    setError('');
    api
      .get('/mandatory-removals', JSON.parse(criteriaKey))
      .then((data) => id === requestId.current && setRows(data.removalRequests ?? []))
      .catch((err) => {
        if (id !== requestId.current) return;
        setRows([]);
        setError(err.message);
      })
      .finally(() => id === requestId.current && setLoading(false));
  }, [criteriaKey]);

  const { pageRows, pagination } = usePagedRows(rows, query.page, PAGE_SIZE);
  const definitions = useMemo(() => buildFilterDefinitions(advisors), [advisors]);
  const filterValues = Object.fromEntries(FILTER_KEYS.map((key) => [key, query[key] ?? '']));
  const hasCriteria = Object.keys(criteria).length > 0;
  const hasDates = DATE_KEYS.some((key) => query[key]);

  return (
    <div className="page removals-page" data-testid="removals-page">
      <header className="page-header">
        <div>
          <h1>Mandatory-course removals</h1>
          <p data-testid="removals-count">
            {loading
              ? 'Requests from Advisors to remove a course from a student’s mandatory list.'
              : `${rows.length} ${rows.length === 1 ? 'request' : 'requests'}${hasCriteria ? ' match' : ''}`}
          </p>
        </div>
      </header>

      <div className="list-tools">
        <SearchBar
          value={query.search ?? ''}
          onChange={(value) => setQuery({ search: value })}
          placeholder="Search by student ID, course code, or advisor name or email"
          testId="removals-search"
        />
        <FilterPanel
          definitions={definitions}
          values={filterValues}
          onChange={(key, value) => setQuery({ [key]: value })}
          onClearAll={() => clearQuery([...FILTER_KEYS, ...DATE_KEYS, 'search'])}
          testId="removals-filters"
        />
        <div className="removal-dates" role="group" aria-label="Submission date">
          <Field
            label="Submitted from"
            type="date"
            value={query.from ?? ''}
            max={query.to || undefined}
            onChange={(event) => setQuery({ from: event.target.value })}
            testId="removals-from"
          />
          <Field
            label="Submitted to"
            type="date"
            value={query.to ?? ''}
            min={query.from || undefined}
            onChange={(event) => setQuery({ to: event.target.value })}
            testId="removals-to"
          />
          {hasDates && (
            <button
              type="button"
              className="removal-link"
              onClick={() => clearQuery(DATE_KEYS)}
              data-testid="removals-dates-clear"
            >
              Clear dates
            </button>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="removal-error" data-testid="removals-error">
          {error}
        </p>
      )}

      <DataTable
        columns={COLUMNS}
        rows={pageRows}
        rowKey="id"
        loading={loading}
        emptyMessage="No removal requests found"
        pagination={pagination}
        onPageChange={(page) => setQuery({ page })}
        onRowClick={(row) => navigate(`/mandatory-removals/${row.id}`, { state: { fromList: location.search } })}
        caption="Mandatory-course removal requests"
        testId="removals"
      />
    </div>
  );
}
