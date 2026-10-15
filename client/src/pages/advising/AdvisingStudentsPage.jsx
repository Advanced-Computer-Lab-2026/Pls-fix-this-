// Reqs 50-52: every active advising student (other advisors' too), with search and filters.
// The API returns every match at once, so the table is paged here. List state lives in the URL.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { usePagedRows } from '../../hooks/usePagedRows.js';
import { useSession } from '../../session/SessionContext.jsx';
import { Button, DataTable, FilterPanel, Icon, SearchBar, StatusBadge } from '../../components/ui';
import {
  FILTER_KEYS,
  buildFilterDefinitions,
  formatDateTime,
  listLabel,
  pendingTypeLabel,
  reasonLabel,
  standingLabel,
} from './advisingFormat.js';
import './advising.css';

const PAGE_SIZE = 20;

const COLUMNS = [
  { key: 'studentId', header: 'Student ID', nowrap: true },
  { key: 'fullName', header: 'Full name', nowrap: true },
  { key: 'gucEmail', header: 'GUC email', nowrap: true },
  { key: 'major', header: 'Major' },
  { key: 'currentSemester', header: 'Semester', numeric: true },
  { key: 'academicStanding', header: 'Standing', nowrap: true, render: (row) => standingLabel(row.academicStanding) },
  {
    key: 'advisingReasons',
    header: 'Advising reasons',
    render: (row) => <span className="advising-small">{listLabel(row.advisingReasons, reasonLabel)}</span>,
  },
  { key: 'assignedAdvisor', header: 'Advisor', nowrap: true, render: (row) => row.assignedAdvisor?.fullName ?? '—' },
  {
    key: 'workflowStatus',
    header: 'Status',
    render: (row) => <StatusBadge status={row.workflowStatus} testId="advising-status" />,
  },
  { key: 'blockingStep', header: 'Blocking step', render: (row) => <span className="advising-small">{row.blockingStep}</span> },
  { key: 'lastUpdate', header: 'Last update', nowrap: true, render: (row) => formatDateTime(row.lastUpdate) },
  {
    key: 'pendingRequestTypes',
    header: 'Pending requests',
    render: (row) => <span className="advising-small">{listLabel(row.pendingRequestTypes, pendingTypeLabel)}</span>,
  },
];

export function AdvisingStudentsPage() {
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
    for (const key of ['search', ...FILTER_KEYS]) if (query[key]) params[key] = query[key];
    return params;
  }, [query]);
  const criteriaKey = JSON.stringify(criteria);

  useEffect(() => {
    const id = ++requestId.current;
    setLoading(true);
    setError('');
    api
      .get('/advising/students', JSON.parse(criteriaKey))
      .then((data) => id === requestId.current && setRows(data.students ?? []))
      .catch((err) => {
        if (id !== requestId.current) return;
        setRows([]);
        setError(err.message);
      })
      .finally(() => id === requestId.current && setLoading(false));
  }, [criteriaKey]);

  const { pageRows, pagination } = usePagedRows(rows, query.page, PAGE_SIZE);
  const definitions = useMemo(() => buildFilterDefinitions(advisors, user), [advisors, user]);
  const filterValues = Object.fromEntries(FILTER_KEYS.map((key) => [key, query[key] ?? '']));
  const hasCriteria = Object.keys(criteria).length > 0;
  const onlyMine = query.advisor === user.id;

  return (
    <div className="page advising-page" data-testid="advising-page">
      <header className="page-header">
        <div>
          <h1>Advising students</h1>
          <p data-testid="advising-count">
            {loading
              ? 'Every advising student, including other advisors’ students.'
              : `${rows.length} ${rows.length === 1 ? 'student' : 'students'}${hasCriteria ? ' match' : ''}`}
          </p>
        </div>
        <Button
          variant={onlyMine ? 'primary' : 'secondary'}
          size="sm"
          aria-pressed={onlyMine}
          onClick={() => setQuery({ advisor: onlyMine ? '' : user.id })}
          testId="advising-mine"
        >
          <Icon name="advisor" size={16} />
          My assigned students
        </Button>
      </header>

      <div className="list-tools">
        <SearchBar
          value={query.search ?? ''}
          onChange={(value) => setQuery({ search: value })}
          placeholder="Search by student ID, name or GUC email"
          testId="advising-search"
        />
        <FilterPanel
          definitions={definitions}
          values={filterValues}
          onChange={(key, value) => setQuery({ [key]: value })}
          onClearAll={() => clearQuery([...FILTER_KEYS, 'search'])}
          testId="advising-filters"
        />
      </div>

      {error && (
        <p role="alert" className="advising-error" data-testid="advising-error">
          {error}
        </p>
      )}

      <DataTable
        columns={COLUMNS}
        rows={pageRows}
        rowKey="studentId"
        loading={loading}
        emptyMessage="No advising students found"
        pagination={pagination}
        onPageChange={(page) => setQuery({ page })}
        onRowClick={(row) => navigate(`/advising/${row.studentId}`, { state: { fromList: location.search } })}
        caption="Advising students"
        testId="advising"
      />
    </div>
  );
}
