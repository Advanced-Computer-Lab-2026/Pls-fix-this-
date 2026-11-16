// Req 122: the coordinator's pending-work dashboard. Every student's workflow status, blocking step
// and requests awaiting action, grouped by student type, request type and advisor. Statuses are
// worked out by the system from what was done; nothing here can be edited. Selecting a group narrows
// the student list underneath (the choice lives in the URL).
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Badge, ClearFilters, DataTable, FilterChips, FilterSelect, Notice, Pagination, Panel, Skeleton, StatusBadge, Toolbar,
} from '../../components/ui';
import './dashboard.css';

const PAGE_SIZE = 20;
const KEYS = ['studentType', 'status', 'requestType', 'advisor', 'pendingOnly'];
const TYPE_LABELS = { normal: 'Normal students', advising: 'Advising students' };
const REQUEST_LABELS = {
  slot_change: 'Slot change',
  mandatory_removal: 'Mandatory removal',
  extra_hours: 'Extra hours',
  exit_exam: 'Exit exam',
  graduation_plan: 'Graduation plan',
};

// A count that narrows the list when selected
function CountButton({ count, label, active, onClick }) {
  return (
    <button type="button" className={`inline-between dashboard-count${active ? ' is-active' : ''}`} onClick={onClick} aria-pressed={active}>
      <span className="text-callout">{label}</span>
      <strong className="tabular">{count}</strong>
    </button>
  );
}

export function DashboardPage() {
  const navigate = useNavigate();
  const [query, setQuery, clearQuery] = useQueryState();
  const page = Number(query.page) || 1;
  const filters = Object.fromEntries(KEYS.map((k) => [k, query[k]]));
  const { data, loading, error } = useLoad(() => api.get('/dashboard', { ...filters, page, limit: PAGE_SIZE }), [JSON.stringify(filters), page]);
  const d = data?.data;
  const narrowed = KEYS.some((k) => query[k]);
  const total = data?.pagination?.total ?? 0;

  // Selecting the group that is already chosen clears it
  const choose = (changes) => {
    const same = Object.entries(changes).every(([k, v]) => String(query[k] ?? '') === String(v ?? ''));
    setQuery(same ? Object.fromEntries(Object.keys(changes).map((k) => [k, ''])) : { ...Object.fromEntries(KEYS.map((k) => [k, ''])), ...changes });
  };

  const columns = [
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
    { key: 'type', header: 'Type', render: (s) => (s.studentType === 'advising' ? 'Advising' : 'Normal') },
    { key: 'status', header: 'Status', render: (s) => <StatusBadge status={s.workflowStatus} /> },
    { key: 'blocking', header: 'Waiting on', render: (s) => (s.blockingStep === 'None' ? <span className="text-secondary">—</span> : s.blockingStep) },
    {
      key: 'requests',
      header: 'Requests awaiting action',
      render: (s) =>
        s.pendingRequestTypes.length ? (
          <span className="chip-group">
            {s.pendingRequestTypes.map((t) => (
              <Badge key={t} tone="warning">
                {REQUEST_LABELS[t] ?? t}
              </Badge>
            ))}
          </span>
        ) : (
          <span className="text-secondary">—</span>
        ),
    },
    { key: 'advisor', header: 'Advisor', render: (s) => s.advisor?.fullName ?? <span className="text-secondary">—</span> },
    { key: 'lastUpdate', header: 'Last change', render: (s) => <span className="nowrap">{formatDateTime(s.lastUpdate)}</span> },
  ];

  return (
    <>
      <PageHeader
        title="Pending work"
        subtitle={
          d
            ? `${d.summary.totalStudents} students · ${d.summary.withPendingRequests} with requests awaiting action · ${d.summary.pendingRequests} requests in all`
            : 'Where every student stands, and what is waiting on whom.'
        }
      />
      {error && <Notice tone="danger">{error.message}</Notice>}
      {!d ? (
        <Skeleton width="100%" height="12rem" radius="var(--radius-lg)" />
      ) : (
        <div className="stack">
          <div className="columns-2">
            {d.byStudentType.map((group) => (
              <Panel key={group.studentType} title={TYPE_LABELS[group.studentType]} description={`${group.total} students, ${group.withPendingRequests} with requests awaiting action`}>
                <div className="stack">
                  {group.statuses.map((s) => (
                    <CountButton
                      key={s.status}
                      label={s.status}
                      count={s.count}
                      active={query.studentType === group.studentType && query.status === s.status}
                      onClick={() => choose({ studentType: group.studentType, status: s.status })}
                    />
                  ))}
                </div>
              </Panel>
            ))}
          </div>
          <div className="columns-2">
            <Panel title="Requests awaiting action" description="Students with a request of each type waiting on a decision.">
              <div className="stack">
                {d.byRequestType.map((t) => (
                  <CountButton key={t.type} label={t.label} count={t.count} active={query.requestType === t.type} onClick={() => choose({ requestType: t.type })} />
                ))}
              </div>
            </Panel>
            <Panel title="By advisor" description="Advising students per advisor, and how many are waiting on a decision.">
              <div className="stack">
                {d.byAdvisor.length === 0 && <p className="text-callout text-secondary">No advising students.</p>}
                {d.byAdvisor.map((g) => {
                  const key = g.advisor ? String(g.advisor.id) : 'none';
                  return (
                    <CountButton
                      key={key}
                      label={`${g.advisor?.fullName ?? 'No advisor'} · ${g.withPendingRequests} waiting`}
                      count={g.total}
                      active={query.advisor === key}
                      onClick={() => choose({ studentType: 'advising', advisor: key })}
                    />
                  );
                })}
              </div>
            </Panel>
          </div>
        </div>
      )}
      <Panel padded={false} title="Students" description={narrowed ? `${total} match the chosen group` : 'Students waiting on someone come first.'}>
        <Toolbar>
          <FilterChips>
            <FilterSelect
              label="Show"
              value={query.pendingOnly}
              onChange={(v) => setQuery({ pendingOnly: v })}
              anyLabel="All students"
              options={[{ value: 'true', label: 'Only with requests awaiting action' }]}
            />
            <ClearFilters visible={narrowed} onClear={() => clearQuery(KEYS)} />
          </FilterChips>
        </Toolbar>
        <DataTable
          label="Students"
          columns={columns}
          rows={d?.students ?? []}
          rowKey={(s) => s.id}
          loading={loading && !data}
          onRowClick={(s) => navigate(`/students/${s.id}`)}
          empty={{ icon: 'students', title: narrowed ? 'No students in this group' : 'No students yet' }}
        />
        <Pagination page={page} totalPages={data?.pagination?.totalPages ?? 1} total={total} pageSize={PAGE_SIZE} onPage={(p) => setQuery({ page: p })} noun="students" />
      </Panel>
    </>
  );
}
