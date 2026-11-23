// Req 122: the coordinator's pending-work dashboard. Every student's workflow status, blocking step
// and requests awaiting action, grouped by student type, request type and Advisor. Statuses are
// worked out by the system from what was done; nothing here can be edited.
//
// Layout: the overall counts, then one grouping at a time (tabs). Each group is a row that opens in
// place to show its students; one group is open at a time. The tab, the open group, a status within
// it and the page all live in the URL, so Back and reload keep the place.
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Badge, DataTable, FilterChips, FilterSelect, Icon, Notice, Pagination, Panel, PersonCell, Skeleton, StatusBadge, Tabs, Toolbar,
} from '../../components/ui';
import './dashboard.css';

const PAGE_SIZE = 10;
const TABS = [
  { id: 'type', label: 'By student type' },
  { id: 'request', label: 'By request type' },
  { id: 'advisor', label: 'By Advisor' },
];
const TYPE_LABELS = { normal: 'Normal students', advising: 'Advising students' };
const REQUEST_LABELS = {
  slot_change: 'Slot change',
  mandatory_removal: 'Mandatory removal',
  extra_hours: 'Extra hours',
  exit_exam: 'Exit exam',
  graduation_plan: 'Graduation plan',
};
const none = <span className="text-secondary">—</span>;

// The groups of one tab: [{ key, title, detail, count, waiting, filter, statuses? }]
// filter is what GET /dashboard is asked for when the group is open.
function groupsOf(tab, d) {
  if (tab === 'request') {
    return d.byRequestType.map((t) => ({
      key: t.type,
      title: t.label ?? REQUEST_LABELS[t.type] ?? t.type,
      detail: 'Students with this request waiting on a decision',
      count: t.count,
      filter: { requestType: t.type },
    }));
  }
  if (tab === 'advisor') {
    return d.byAdvisor.map((g) => {
      const key = g.advisor ? String(g.advisor.id) : 'none';
      return {
        key,
        title: g.advisor?.fullName ?? 'No advisor assigned',
        detail: `${g.total} advising ${g.total === 1 ? 'student' : 'students'}`,
        count: g.total,
        waiting: g.withPendingRequests,
        filter: { studentType: 'advising', advisor: key },
      };
    });
  }
  return d.byStudentType.map((g) => ({
    key: g.studentType,
    title: TYPE_LABELS[g.studentType] ?? g.studentType,
    detail: `${g.statuses.filter((s) => s.count).length} workflow statuses in use`,
    count: g.total,
    waiting: g.withPendingRequests,
    filter: { studentType: g.studentType },
    statuses: g.statuses,
  }));
}

function Summary({ summary }) {
  const tiles = [
    { label: 'Students', value: summary.totalStudents },
    // Req 122's wording: the requests themselves (one student can have several waiting)
    { label: 'Requests awaiting action', value: summary.pendingRequests, tone: summary.pendingRequests ? 'warning' : undefined },
  ];
  return (
    <div className="dashboard-summary">
      {tiles.map((t) => (
        <div key={t.label} className={`dashboard-tile${t.tone ? ` is-${t.tone}` : ''}`}>
          <span className="dashboard-tile-value tabular">{t.value}</span>
          <span className="text-footnote text-secondary">{t.label}</span>
        </div>
      ))}
    </div>
  );
}

// The students of the open group, loaded when it opens
function GroupStudents({ tab, group, query, setQuery }) {
  const navigate = useNavigate();
  const page = Number(query.page) || 1;
  const criteria = { ...group.filter, status: query.status, pendingOnly: query.pendingOnly, page, limit: PAGE_SIZE };
  const { data, loading, error } = useLoad(() => api.get('/dashboard', criteria), [JSON.stringify(criteria)]);
  const total = data?.pagination?.total ?? 0;

  // Normal students have no advisor, no advising workflow to block and no requests to wait on
  const normal = group.filter.studentType === 'normal';
  const columns = [
    { key: 'student', header: 'Student', render: (s) => <PersonCell name={s.fullName} detail={s.studentId} /> },
    tab !== 'type' && { key: 'type', header: 'Student type', render: (s) => (s.studentType === 'advising' ? 'Advising' : 'Normal') },
    { key: 'status', header: 'Workflow status', render: (s) => <StatusBadge status={s.workflowStatus} /> },
    !normal && { key: 'blocking', header: 'Blocking step', render: (s) => (s.blockingStep === 'None' ? none : s.blockingStep) },
    !normal && {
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
          none
        ),
    },
    tab !== 'advisor' && !normal && { key: 'advisor', header: 'Advisor', render: (s) => s.advisor?.fullName ?? none },
    { key: 'lastUpdate', header: 'Last change', render: (s) => <span className="nowrap">{formatDateTime(s.lastUpdate)}</span> },
  ].filter(Boolean);

  return (
    <div className="dashboard-group-body">
      <Toolbar>
        {/* Within a student type: narrow to one workflow status. Outside FilterChips: the filter row
            only draws real filters (FilterSelect, FilterDate), so these buttons would be dropped */}
        {group.statuses && (
            <span className="chip-group">
              {group.statuses
                .filter((s) => s.count)
                .map((s) => {
                  const active = query.status === s.status;
                  return (
                    <button
                      key={s.status}
                      type="button"
                      className={`dashboard-status${active ? ' is-active' : ''}`}
                      aria-pressed={active}
                      onClick={() => setQuery({ status: active ? '' : s.status })}
                    >
                      {s.status} <strong className="tabular">{s.count}</strong>
                    </button>
                  );
                })}
            </span>
          )}
        <FilterChips>
          {tab !== 'request' && !normal && (
            <FilterSelect
              label="Show"
              value={query.pendingOnly}
              onChange={(v) => setQuery({ pendingOnly: v })}
              anyLabel="All students"
              options={[{ value: 'true', label: 'Only with requests awaiting action' }]}
            />
          )}
        </FilterChips>
      </Toolbar>
      {error && <Notice tone="danger">{error.message}</Notice>}
      <DataTable
        label={`Students: ${group.title}`}
        columns={columns}
        rows={data?.data?.students ?? []}
        rowKey={(s) => s.id}
        loading={loading && !data}
        onRowClick={(s) => navigate(`/students/${s.id}`)}
        empty={{ icon: 'students', title: 'No students match' }}
      />
      {total > PAGE_SIZE && (
        <Pagination page={page} totalPages={data?.pagination?.totalPages ?? 1} total={total} pageSize={PAGE_SIZE} onPage={(p) => setQuery({ page: p })} noun="students" />
      )}
    </div>
  );
}

// One group: a row that opens in place
function GroupRow({ tab, group, open, onToggle, query, setQuery }) {
  const empty = !group.count;
  const bodyId = `dashboard-group-${tab}-${group.key}`;
  return (
    <li className={`dashboard-group${open ? ' is-open' : ''}`}>
      <button type="button" className="dashboard-group-head" aria-expanded={open} aria-controls={bodyId} disabled={empty} onClick={onToggle}>
        <Icon name={open ? 'chevron-down' : 'chevron-right'} size={16} className="dashboard-group-chevron" />
        <span className="dashboard-group-title">
          <strong>{group.title}</strong>
          <span className="text-footnote text-secondary">{empty ? 'None right now' : group.detail}</span>
        </span>
        {group.waiting > 0 && <Badge tone="warning">{group.waiting} waiting</Badge>}
        <span className="dashboard-group-count tabular">{group.count}</span>
      </button>
      {open && (
        <div id={bodyId}>
          <GroupStudents tab={tab} group={group} query={query} setQuery={setQuery} />
        </div>
      )}
    </li>
  );
}

export function DashboardPage() {
  const [query, setQuery] = useQueryState();
  const tab = TABS.some((t) => t.id === query.tab) ? query.tab : 'type';
  // The overall counts and groups only (the students load per open group)
  const { data, error } = useLoad(() => api.get('/dashboard', { limit: 1 }), []);
  const d = data?.data;
  const groups = d ? groupsOf(tab, d) : [];

  // Opening a group (or switching tab) starts its list fresh: no status, page 1
  const reset = { status: '', pendingOnly: '', page: '' };
  const toggle = (key) => setQuery({ ...reset, open: query.open === key ? '' : key });

  return (
    <>
      <PageHeader title="Pending work" subtitle="Where every student stands, and what is waiting on whom. Open a group to see its students." />
      {error && <Notice tone="danger">{error.message}</Notice>}
      {!d ? (
        <Skeleton width="100%" height="14rem" radius="var(--radius-lg)" />
      ) : (
        <div className="stack">
          <Summary summary={d.summary} />
          <Panel padded={false}>
            <div className="dashboard-tabs">
              <Tabs label="Group students" tabs={TABS} value={tab} onChange={(id) => setQuery({ ...reset, tab: id, open: '' })} />
            </div>
            {groups.length === 0 ? (
              <p className="dashboard-empty text-callout text-secondary">Nothing to group yet.</p>
            ) : (
              <ul className="dashboard-groups">
                {groups.map((g) => (
                  <GroupRow key={g.key} tab={tab} group={g} open={query.open === g.key} onToggle={() => toggle(g.key)} query={query} setQuery={setQuery} />
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}
    </>
  );
}
