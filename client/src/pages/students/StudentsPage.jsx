// Reqs 6-8: every student (normal and advising), searchable and filterable, paged by the server.
// Search, filters and page live in the URL. A row opens the student.
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDate, formatDateTime, timeAgo } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Badge, DataTable, FilterBar, FilterSelect, Notice, Pagination, Panel, PersonCell, SearchField, StatusBadge, Toolbar,
} from '../../components/ui';
import { standingLabel, studentTypeLabel } from './studentFormat.js';
import './students.css';

const PAGE_SIZE = 20;
const FILTER_KEYS = ['studentType', 'major', 'currentSemester', 'academicStanding', 'advisor', 'workflowStatus', 'blockingStep', 'accountStatus'];

const COLUMNS = [
  {
    key: 'student',
    header: 'Student',
    render: (s) => (
      <PersonCell name={s.fullName} detail={s.studentId} />
    ),
  },
  { key: 'gucEmail', header: 'GUC email', render: (s) => <span className="students-email">{s.gucEmail ?? '—'}</span> },
  // Two lines per cell so the whole row fits without scrolling: the type with the standing under it,
  // and the major with the semester under it
  {
    key: 'studentType',
    header: 'Type',
    render: (s) => (
      <span className="cell-two">
        <span>
          <Badge tone={s.studentType === 'advising' ? 'accent' : 'neutral'}>{s.studentType === 'advising' ? 'Advising' : 'Normal'}</Badge>
        </span>
        <span>{standingLabel(s.academicStanding)}</span>
      </span>
    ),
  },
  {
    key: 'program',
    header: 'Major',
    render: (s) => (
      <span className="cell-two">
        <span className="nowrap">{s.major}</span>
        <span className="nowrap">Semester {s.currentSemester}</span>
      </span>
    ),
  },
  { key: 'advisor', header: 'Advisor', render: (s) => s.assignedAdvisor?.fullName ?? <span className="text-secondary">—</span> },
  { key: 'workflowStatus', header: 'Status', render: (s) => <StatusBadge status={s.workflowStatus} /> },
  // Worked out by the system with the status: what the schedule is waiting on ('None' when nothing)
  { key: 'blockingStep', header: 'Blocking step', wrap: true, render: (s) => (!s.blockingStep || s.blockingStep === 'None' ? <span className="text-secondary">—</span> : <span className="students-blocking">{s.blockingStep}</span>) },
  // The date, and how long ago under it (the exact time on hover)
  {
    key: 'lastUpdate',
    header: 'Last update',
    render: (s) =>
      s.lastUpdate ? (
        <span className="cell-two" title={formatDateTime(s.lastUpdate)}>
          <span className="nowrap tabular">{formatDate(s.lastUpdate)}</span>
          <span className="nowrap">{timeAgo(s.lastUpdate)}</span>
        </span>
      ) : (
        <span className="text-secondary">—</span>
      ),
  },
  {
    key: 'account',
    header: 'Account',
    render: (s) => (s.accountStatus === 'inactive' ? <Badge tone="danger">Inactive</Badge> : <Badge tone="success">Active</Badge>),
  },
];

export function StudentsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery, clearQuery] = useQueryState();
  const page = Number(query.page) || 1;
  const criteria = { search: query.search, page, limit: PAGE_SIZE, ...Object.fromEntries(FILTER_KEYS.map((k) => [k, query[k]])) };
  const { data, loading, error } = useLoad(() => api.get('/students', criteria), [JSON.stringify(criteria)]);
  const { data: options } = useLoad(() => api.get('/students/filter-options').then((d) => d.data), []);
  const narrowed = Boolean(query.search) || FILTER_KEYS.some((k) => query[k]);
  // "Schedule Not Assigned" is left out of the status filter (it stays on each student's row)
  const HIDDEN_STATUSES = ['Schedule Not Assigned'];
  const statuses = (options
    ? query.studentType === 'normal'
      ? options.workflowStatuses.normal
      : query.studentType === 'advising'
        ? options.workflowStatuses.advising
        : [...options.workflowStatuses.normal, ...options.workflowStatuses.advising]
    : []).filter((s) => !HIDDEN_STATUSES.includes(s));
  const total = data?.pagination?.total ?? 0;

  return (
    <>
      <PageHeader title="Students" subtitle={data ? `${total} ${total === 1 ? 'student' : 'students'}${narrowed ? ' match' : ''}` : 'Every student, normal and advising.'} />
      {error && <Notice tone="danger">{error.message}</Notice>}
      <Panel padded={false} className="students-list">
        <Toolbar>
          <SearchField value={query.search ?? ''} onChange={(search) => setQuery({ search })} placeholder="Search by name, student ID or email" />
          <FilterBar
            count={data ? total : undefined}
            noun="students"
            onClearAll={() => clearQuery([...FILTER_KEYS, 'search'])}
            filters={[
              <FilterSelect
                label="Type"
                value={query.studentType}
                onChange={(v) => setQuery({ studentType: v, workflowStatus: '' })}
                options={(options?.studentTypes ?? ['normal', 'advising']).map((t) => ({ value: t, label: studentTypeLabel(t) }))}
              />,
              <FilterSelect label="Workflow status" value={query.workflowStatus} onChange={(v) => setQuery({ workflowStatus: v })} options={statuses.map((s) => ({ value: s, label: s }))} />,
              <FilterSelect
                label="Blocking step"
                value={query.blockingStep}
                onChange={(v) => setQuery({ blockingStep: v })}
                options={(options?.blockingSteps ?? []).map((step) => ({ value: step, label: step }))}
              />,
              <FilterSelect label="Major" value={query.major} onChange={(v) => setQuery({ major: v })} options={(options?.majors ?? []).map((m) => ({ value: m, label: m }))} />,
              <FilterSelect
                label="Semester"
                value={query.currentSemester}
                onChange={(v) => setQuery({ currentSemester: v })}
                options={Array.from({ length: 10 }, (_, i) => i + 1).map((n) => ({ value: n, label: `Semester ${n}` }))}
              />,
              <FilterSelect
                label="Standing"
                value={query.academicStanding}
                onChange={(v) => setQuery({ academicStanding: v })}
                options={(options?.academicStandings ?? []).map((s) => ({ value: s, label: standingLabel(s) }))}
              />,
              <FilterSelect label="Advisor" value={query.advisor} onChange={(v) => setQuery({ advisor: v })} options={(options?.advisors ?? []).map((a) => ({ value: a.id, label: a.fullName }))} />,
              <FilterSelect
                label="Account status"
                value={query.accountStatus}
                onChange={(v) => setQuery({ accountStatus: v })}
                options={[
                  { value: 'active', label: 'Active' },
                  { value: 'inactive', label: 'Inactive' },
                ]}
              />,
            ]}
          />
        </Toolbar>
        <DataTable
          label="Students"
          columns={COLUMNS}
          rows={data?.data ?? []}
          rowKey={(s) => s.id}
          loading={loading && !data}
          onRowClick={(s) => navigate(`/students/${s.id}`, { state: { fromList: location.search } })}
          empty={narrowed ? { icon: 'search', title: 'No students match', text: 'Try another search or clear the filters.' } : { icon: 'students', title: 'No students yet' }}
        />
        <Pagination
          page={page}
          totalPages={data?.pagination?.totalPages ?? 1}
          total={total}
          pageSize={PAGE_SIZE}
          onPage={(p) => setQuery({ page: p })}
          noun="students"
        />
      </Panel>
    </>
  );
}
