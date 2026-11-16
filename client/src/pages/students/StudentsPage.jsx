// Reqs 6-8: every student (normal and advising), searchable and filterable, paged by the server.
// Search, filters and page live in the URL. A row opens the student.
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Badge, ClearFilters, DataTable, FilterChips, FilterSelect, Notice, Pagination, Panel, SearchField, StatusBadge, Toolbar,
} from '../../components/ui';
import { standingLabel, studentTypeLabel } from './studentFormat.js';

const PAGE_SIZE = 20;
const FILTER_KEYS = ['studentType', 'major', 'currentSemester', 'academicStanding', 'advisor', 'workflowStatus', 'accountStatus'];

const COLUMNS = [
  {
    key: 'student',
    header: 'Student',
    render: (s) => (
      <span className="cell-two">
        <strong>{s.fullName}</strong>
        <span className="tabular">{s.studentId}</span>
      </span>
    ),
  },
  { key: 'studentType', header: 'Type', render: (s) => <Badge tone={s.studentType === 'advising' ? 'accent' : 'neutral'}>{s.studentType === 'advising' ? 'Advising' : 'Normal'}</Badge> },
  { key: 'program', header: 'Major', render: (s) => `${s.major} · semester ${s.currentSemester}` },
  { key: 'standing', header: 'Standing', render: (s) => standingLabel(s.academicStanding) },
  { key: 'advisor', header: 'Advisor', render: (s) => s.assignedAdvisor?.fullName ?? <span className="text-secondary">—</span> },
  { key: 'workflowStatus', header: 'Status', render: (s) => <StatusBadge status={s.workflowStatus} /> },
  { key: 'account', header: 'Account', render: (s) => (s.accountStatus === 'inactive' ? <Badge tone="danger">Inactive</Badge> : null) },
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
  const statuses = options
    ? query.studentType === 'normal'
      ? options.workflowStatuses.normal
      : query.studentType === 'advising'
        ? options.workflowStatuses.advising
        : [...options.workflowStatuses.normal, ...options.workflowStatuses.advising]
    : [];
  const total = data?.pagination?.total ?? 0;

  return (
    <>
      <PageHeader title="Students" subtitle={data ? `${total} ${total === 1 ? 'student' : 'students'}${narrowed ? ' match' : ''}` : 'Every student, normal and advising.'} />
      {error && <Notice tone="danger">{error.message}</Notice>}
      <Panel padded={false}>
        <Toolbar>
          <SearchField value={query.search ?? ''} onChange={(search) => setQuery({ search })} placeholder="Search by name, student ID or email" />
          <FilterChips>
            <FilterSelect
              label="Semester"
              value={query.currentSemester}
              onChange={(v) => setQuery({ currentSemester: v })}
              options={(options?.semesters ?? []).map((n) => ({ value: n, label: `Semester ${n}` }))}
            />
            <ClearFilters visible={narrowed} onClear={() => clearQuery([...FILTER_KEYS, 'search'])} />
          </FilterChips>
        </Toolbar>
        <DataTable
          label="Students"
          columnFilters={{
            studentType: (
              <FilterSelect
                label="Type"
                value={query.studentType}
                onChange={(v) => setQuery({ studentType: v, workflowStatus: '' })}
                options={(options?.studentTypes ?? ['normal', 'advising']).map((t) => ({ value: t, label: studentTypeLabel(t) }))}
              />
            ),
            program: (
              <FilterSelect label="Major" value={query.major} onChange={(v) => setQuery({ major: v })} options={(options?.majors ?? []).map((m) => ({ value: m, label: m }))} />
            ),
            standing: (
              <FilterSelect
                label="Standing"
                value={query.academicStanding}
                onChange={(v) => setQuery({ academicStanding: v })}
                options={(options?.academicStandings ?? []).map((s) => ({ value: s, label: standingLabel(s) }))}
              />
            ),
            advisor: (
              <FilterSelect label="Advisor" value={query.advisor} onChange={(v) => setQuery({ advisor: v })} options={(options?.advisors ?? []).map((a) => ({ value: a.id, label: a.fullName }))} />
            ),
            workflowStatus: (
              <FilterSelect label="Status" value={query.workflowStatus} onChange={(v) => setQuery({ workflowStatus: v })} options={statuses.map((s) => ({ value: s, label: s }))} />
            ),
            account: (
              <FilterSelect
                label="Account"
                value={query.accountStatus}
                onChange={(v) => setQuery({ accountStatus: v })}
                options={[
                  { value: 'active', label: 'Active' },
                  { value: 'inactive', label: 'Inactive' },
                ]}
              />
            ),
          }}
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
