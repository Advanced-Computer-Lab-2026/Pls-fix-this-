// Reqs 110-112: the submitted graduation plans and their statuses, with a search (student ID,
// Advisor name or GUC email) and filters (status, Advisor, submission date). A Coordinator sees
// every submitted plan; an Advisor the ones they submitted. Private drafts never appear (they stay
// with the Advisor who created them). The API returns every match at once, so the table is paged here.
// List state lives in the URL.
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { useLoad, usePaged } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { useSession } from '../../session/SessionContext.jsx';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  DataTable, FilterBar, FilterDate, FilterSelect, Notice, Pagination, Panel, PersonCell, SearchField, StatusBadge, Toolbar,
} from '../../components/ui';
import { PLAN_TONES } from './GraduationPlanTab.jsx';
import './graduationPlans.css';

const STATUSES = ['Submitted', 'Accepted', 'Rejected'];
const KEYS = ['search', 'status', 'advisor', 'submittedOn'];

const COLUMNS = [
  {
    key: 'student',
    header: 'Student',
    render: (row) => <PersonCell name={row.student.fullName ?? '—'} detail={row.student.studentId} />,
  },
  {
    key: 'submittedBy',
    header: 'Advisor',
    render: (row) => (
      <span className="cell-two">
        <span>{row.submittedBy?.fullName ?? '—'}</span>
        <span className="text-secondary">{row.submittedBy?.gucEmail}</span>
      </span>
    ),
  },
  {
    key: 'status',
    header: 'Status',
    render: (row) => <StatusBadge status={row.status} tone={PLAN_TONES[row.status]} />,
  },
  {
    key: 'graduatesOnTime',
    header: 'Graduation',
    render: (row) => (
      <span className="cell-two">
        <StatusBadge status={row.graduatesOnTime ? 'On time' : 'Not on time'} tone={row.graduatesOnTime ? 'success' : 'danger'} />
        <span className="text-secondary">{row.lastSemester ? `Ends in semester ${row.lastSemester}` : 'No courses yet'}</span>
      </span>
    ),
  },
  {
    key: 'submittedAt',
    header: 'Submitted',
    render: (row) => <span className="nowrap">{row.submittedAt ? formatDateTime(row.submittedAt) : '—'}</span>,
  },
];

export function GraduationPlansPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery, clearQuery] = useQueryState();
  const criteria = Object.fromEntries(KEYS.filter((k) => query[k]).map((k) => [k, query[k]]));
  const { user } = useSession();
  const { data: allRows, loading, error } = useLoad(
    () => api.get('/graduation-plans', criteria).then((d) => d.graduationPlans ?? []),
    [JSON.stringify(criteria)]
  );
  const { data: advisors } = useLoad(() => api.get('/advising/advisors').then((d) => d.advisors ?? []), []);

  // The server sends a Coordinator every submitted plan, an Advisor only the ones they submitted
  const isAdvisor = user?.role === 'advisor';
  const rows = allRows;
  const paged = usePaged(rows ?? [], query.page);
  const narrowed = KEYS.some((k) => query[k]);
  const intro = isAdvisor ? 'The graduation plans you submitted and their statuses.' : 'Every submitted graduation plan and its status.';

  return (
    <>
      <PageHeader
        title="Graduation plans"
        subtitle={rows ? `${rows.length} ${rows.length === 1 ? 'plan' : 'plans'}${narrowed ? ' match' : ''}` : intro}
      />
      {error && <Notice tone="danger">{error.message}</Notice>}
      <Panel padded={false}>
        <Toolbar>
          {/* An Advisor only sees their own few submissions: the filters are enough */}
          {!isAdvisor && (
            <SearchField
              value={query.search ?? ''}
              onChange={(search) => setQuery({ search })}
              placeholder="Search by student ID, or advisor name or email"
            />
          )}
          <FilterBar
            count={rows ? rows.length : undefined}
            noun="plans"
            onClearAll={() => clearQuery(KEYS)}
            filters={[
              <FilterSelect
                label="Status"
                value={query.status}
                onChange={(v) => setQuery({ status: v })}
                options={STATUSES.map((s) => ({ value: s, label: s }))}
              />,
              // Only a Coordinator sees other Advisors' plans, so only they filter by Advisor
              !isAdvisor && (
                <FilterSelect
                  label="Advisor"
                  value={query.advisor}
                  onChange={(v) => setQuery({ advisor: v })}
                  options={(advisors ?? []).map((a) => ({ value: String(a.id), label: a.fullName }))}
                />
              ),
              <FilterDate label="Submitted on" value={query.submittedOn} onChange={(v) => setQuery({ submittedOn: v })} />,
            ]}
          />
        </Toolbar>
        <DataTable
          label="Submitted graduation plans"
          // The Advisor column would always show the Advisor themself
          columns={isAdvisor ? COLUMNS.filter((c) => c.key !== 'submittedBy') : COLUMNS}
          rows={paged.pageRows}
          rowKey={(r) => r.id}
          loading={loading && !allRows}
          // Rejected (the student's own Advisor): the plan builder on the student's Graduation plan
          // tab, to correct and resubmit. Submitted / accepted: the read-only plan.
          onRowClick={(r) =>
            r.canEdit
              ? navigate(`/advising/${r.student.studentId}?tab=graduation`, { state: { fromGraduationPlans: location.search } })
              : navigate(`/graduation-plans/${r.id}`, { state: { fromList: location.search } })
          }
          empty={narrowed ? { icon: 'search', title: 'No plans match' } : { icon: 'history', title: 'No submitted graduation plans yet' }}
        />
        <Pagination {...paged} onPage={(page) => setQuery({ page })} noun="plans" />
      </Panel>
    </>
  );
}
