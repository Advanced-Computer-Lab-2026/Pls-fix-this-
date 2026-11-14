// Reqs 110-112: the submitted graduation plans and their statuses, with a search (student ID,
// Advisor name or GUC email) and filters (status, Advisor, submission date). A Coordinator
// sees every submitted plan; an Advisor the ones they submitted and those of their students.
// Private drafts never appear. The API returns every match at once, so the table is paged here.
// List state lives in the URL.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { usePagedRows } from '../../hooks/usePagedRows.js';
import { useSession } from '../../session/SessionContext.jsx';
import { DataTable, Field, FilterPanel, SearchBar, StatusBadge } from '../../components/ui';
import { PLAN_TONES } from './GraduationPlanTab.jsx';
import '../mandatory-removals/removals.css';
import './graduationPlans.css';

const PAGE_SIZE = 20;
const STATUSES = ['Submitted', 'Accepted', 'Rejected'];
const FILTER_KEYS = ['status', 'advisor'];
const DATE_KEYS = ['submittedOn'];

const COLUMNS = [
  { key: 'submittedAt', header: 'Submitted', render: (row) => (row.submittedAt ? formatDateTime(row.submittedAt) : '—') },
  {
    key: 'student',
    header: 'Student',
    render: (row) => (
      <>
        {row.student.studentId}
        <span className="gplan-sub">{row.student.fullName ?? '—'}</span>
      </>
    ),
  },
  {
    key: 'submittedBy',
    header: 'Advisor',
    render: (row) => (
      <>
        {row.submittedBy?.fullName ?? '—'}
        <span className="gplan-sub">{row.submittedBy?.gucEmail}</span>
      </>
    ),
  },
  {
    key: 'status',
    header: 'Status',
    render: (row) => <StatusBadge status={row.status} tone={PLAN_TONES[row.status]} testId="graduation-plans-status" />,
  },
  {
    key: 'graduatesOnTime',
    header: 'Graduation',
    render: (row) => (
      <>
        <StatusBadge
          status={row.graduatesOnTime ? 'On time' : 'Not on time'}
          tone={row.graduatesOnTime ? 'success' : 'danger'}
          testId="graduation-plans-on-time"
        />
        <span className="gplan-sub">{row.lastSemester ? `Ends in semester ${row.lastSemester}` : 'No courses yet'}</span>
      </>
    ),
  },
];

export function GraduationPlansPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useSession();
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
      .get('/graduation-plans', JSON.parse(criteriaKey))
      .then((data) => id === requestId.current && setRows(data.graduationPlans ?? []))
      .catch((err) => {
        if (id !== requestId.current) return;
        setRows([]);
        setError(err.message);
      })
      .finally(() => id === requestId.current && setLoading(false));
  }, [criteriaKey]);

  const { pageRows, pagination } = usePagedRows(rows, query.page, PAGE_SIZE);
  const definitions = useMemo(
    () => [
      { key: 'status', label: 'Status', options: STATUSES.map((s) => ({ value: s, label: s })) },
      { key: 'advisor', label: 'Advisor', options: advisors.map((a) => ({ value: String(a.id), label: a.fullName })) },
    ],
    [advisors]
  );
  const filterValues = Object.fromEntries(FILTER_KEYS.map((key) => [key, query[key] ?? '']));
  const hasCriteria = Object.keys(criteria).length > 0;
  const hasDates = DATE_KEYS.some((key) => query[key]);
  const isCoordinator = user?.role === 'coordinator';

  return (
    <div className="page graduation-plans-page" data-testid="graduation-plans-page">
      <header className="page-header">
        <div>
          <h1>Graduation plans</h1>
          <p data-testid="graduation-plans-count">
            {loading
              ? isCoordinator
                ? 'Every submitted graduation plan and its status.'
                : 'The graduation plans you submitted and those of your students.'
              : `${rows.length} ${rows.length === 1 ? 'plan' : 'plans'}${hasCriteria ? ' match' : ''}`}
          </p>
        </div>
      </header>

      <div className="list-tools">
        <SearchBar
          value={query.search ?? ''}
          onChange={(value) => setQuery({ search: value })}
          placeholder="Search by student ID, or advisor name or email"
          testId="graduation-plans-search"
        />
        <FilterPanel
          definitions={definitions}
          values={filterValues}
          onChange={(key, value) => setQuery({ [key]: value })}
          onClearAll={() => clearQuery([...FILTER_KEYS, ...DATE_KEYS, 'search'])}
          testId="graduation-plans-filters"
        />
        <div className="removal-dates" role="group" aria-label="Submission date">
          <Field
            label="Submission date"
            type="date"
            value={query.submittedOn ?? ''}
            onChange={(event) => setQuery({ submittedOn: event.target.value })}
            testId="graduation-plans-date"
          />
          {hasDates && (
            <button
              type="button"
              className="removal-link"
              onClick={() => clearQuery(DATE_KEYS)}
              data-testid="graduation-plans-date-clear"
            >
              Clear date
            </button>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="notice notice-danger" data-testid="graduation-plans-error">
          {error}
        </p>
      )}

      <DataTable
        columns={COLUMNS}
        rows={pageRows}
        rowKey="id"
        loading={loading}
        emptyMessage="No submitted graduation plans found"
        pagination={pagination}
        onPageChange={(page) => setQuery({ page })}
        onRowClick={(row) => navigate(`/graduation-plans/${row.id}`, { state: { fromList: location.search } })}
        caption="Submitted graduation plans"
        testId="graduation-plans"
      />
    </div>
  );
}
