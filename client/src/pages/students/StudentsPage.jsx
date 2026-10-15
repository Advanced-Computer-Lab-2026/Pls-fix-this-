// Reqs 6-8: every student, with search and filters. All list state lives in the URL, so a reload,
// a shared link or the Back button returns to the same results.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { DataTable, FilterPanel, SearchBar, StatusBadge } from '../../components/ui';
import {
  FILTER_KEYS,
  buildFilterDefinitions,
  formatDateTime,
  standingLabel,
  studentTypeLabel,
  workflowStatusesFor,
} from './studentFormat.js';
import './students.css';

const PAGE_SIZE = 20;

// The workflow status is a read-only badge: it is derived by the server and never edited here
const COLUMNS = [
  { key: 'fullName', header: 'Full name', nowrap: true },
  { key: 'gucEmail', header: 'GUC email', nowrap: true },
  { key: 'studentId', header: 'Student ID', nowrap: true },
  { key: 'studentType', header: 'Type', render: (row) => studentTypeLabel(row.studentType) },
  { key: 'major', header: 'Major' },
  { key: 'currentSemester', header: 'Semester', numeric: true },
  { key: 'assignedAdvisor', header: 'Advisor', nowrap: true, render: (row) => row.assignedAdvisor?.fullName ?? '—' },
  {
    key: 'workflowStatus',
    header: 'Workflow status',
    render: (row) => <StatusBadge status={row.workflowStatus} testId="students-status" />,
  },
  { key: 'blockingStep', header: 'Blocking step', render: (row) => <span className="students-blocking">{row.blockingStep}</span> },
  { key: 'lastUpdate', header: 'Last update', nowrap: true, render: (row) => formatDateTime(row.lastUpdate) },
];

export function StudentsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery, clearQuery] = useQueryState({ page: '1' });
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [options, setOptions] = useState(null);
  const requestId = useRef(0);

  // Filter options load once; the panel stays empty until they arrive
  useEffect(() => {
    api
      .get('/students/filter-options')
      .then(({ data }) => setOptions(data))
      .catch((err) => setError(err.message));
  }, []);

  // Reload whenever the query string changes. Only the newest request may update the table, so a
  // slow answer to an older search cannot replace a newer one.
  const search = location.search;
  useEffect(() => {
    const id = ++requestId.current;
    const params = Object.fromEntries(new URLSearchParams(search));
    setLoading(true);
    setError('');
    api
      .get('/students', { ...params, page: params.page ?? 1, limit: PAGE_SIZE })
      .then(({ data, pagination: pages }) => {
        if (id !== requestId.current) return;
        setRows(data ?? []);
        setPagination(pages ?? null);
      })
      .catch((err) => {
        if (id !== requestId.current) return;
        setRows([]);
        setPagination(null);
        setError(err.message);
      })
      .finally(() => id === requestId.current && setLoading(false));
  }, [search]);

  const definitions = useMemo(() => buildFilterDefinitions(options, query.studentType), [options, query.studentType]);
  const filterValues = Object.fromEntries(FILTER_KEYS.map((key) => [key, query[key] ?? '']));

  function handleFilterChange(key, value) {
    const changes = { [key]: value };
    // Normal and advising students have different status lists: drop a status the new type cannot have
    if (key === 'studentType' && query.workflowStatus) {
      const allowed = workflowStatusesFor(options, value);
      if (!allowed.includes(query.workflowStatus)) changes.workflowStatus = '';
    }
    setQuery(changes);
  }

  const hasCriteria = Boolean(query.search) || FILTER_KEYS.some((key) => query[key]);

  return (
    <div className="page students-page" data-testid="students-page">
      <header className="page-header">
        <div>
          <h1>Students</h1>
          <p>
            {pagination
              ? `${pagination.total} ${pagination.total === 1 ? 'student' : 'students'}${hasCriteria ? ' match' : ''}`
              : 'Every normal and advising student.'}
          </p>
        </div>
      </header>

      <div className="list-tools">
        <SearchBar
          value={query.search ?? ''}
          onChange={(value) => setQuery({ search: value })}
          placeholder="Search by student ID, name or GUC email"
          testId="students-search"
        />
        <FilterPanel
          definitions={definitions}
          values={filterValues}
          onChange={handleFilterChange}
          onClearAll={() => clearQuery([...FILTER_KEYS, 'search'])}
          testId="students-filters"
        />
      </div>

      {error && (
        <p role="alert" className="students-error" data-testid="students-error">
          {error}
        </p>
      )}

      <DataTable
        columns={COLUMNS}
        rows={rows}
        loading={loading}
        emptyMessage="No students found"
        pagination={pagination}
        onPageChange={(page) => setQuery({ page })}
        onRowClick={(row) => navigate(`/students/${row.id}`, { state: { fromList: location.search } })}
        caption="Students"
        testId="students"
      />
    </div>
  );
}
