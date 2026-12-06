// Reqs 50-52: the advisor's advising students (every active one, theirs first by the Advisor filter),
// searchable and filterable. A row opens the student's advising workspace.
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { useLoad, usePaged } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { useSession } from '../../session/SessionContext.jsx';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Badge, Button, DataTable, FilterBar, FilterSelect, Notice, Pagination, Panel, PersonCell, SearchField, StatusBadge, Toolbar,
} from '../../components/ui';
import { REASON_LABELS } from '../students/studentFormat.js';

const FILTER_KEYS = ['advisor', 'major', 'reason', 'status', 'pendingType'];
const STATUSES = ['Not Started', 'Draft', 'Ready for Student Review', 'Change Request Pending', 'Pending Approval', 'Awaiting Payment Choice', 'Deferred to Next Installment', 'Ready to Process', 'Processed', 'Reopened'];
const PENDING = { slot_change: 'Slot change', mandatory_removal: 'Mandatory removal', extra_hours: 'Extra hours', exit_exam: 'Exit exam', graduation_plan: 'Graduation plan' };

const COLUMNS = [
  {
    key: 'student',
    header: 'Student',
    render: (s) => (
      <PersonCell name={s.fullName} detail={s.studentId} />
    ),
  },
  { key: 'program', header: 'Major', render: (s) => <span className="nowrap">{`${s.major} · semester ${s.currentSemester}`}</span> },
  {
    key: 'advisor',
    header: 'Assigned advisor',
    // Sprint 3: a cover for an advisor on sick leave says so
    render: (s) => (
      <span className="cell-two">
        <span>{s.assignedAdvisor?.fullName ?? '—'}</span>
        {s.coveringFor && (
          <span className="text-footnote text-secondary">
            Covering for {s.coveringFor.coverFor?.fullName ?? 'an advisor'}
            {s.coveringFor.until ? ` until ${new Date(s.coveringFor.until).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}
          </span>
        )}
      </span>
    ),
  },
  { key: 'workflowStatus', header: 'Workflow status', render: (s) => <StatusBadge status={s.workflowStatus} /> },
  { key: 'blockingStep', header: 'Blocking step', render: (s) => (!s.blockingStep || s.blockingStep === 'None' ? '—' : s.blockingStep) },
  {
    key: 'pending',
    header: 'Pending request',
    render: (s) =>
      s.pendingRequestTypes.length ? (
        <span className="inline">
          {s.pendingRequestTypes.map((t) => (
            <Badge key={t} tone="warning">
              {PENDING[t] ?? t}
            </Badge>
          ))}
        </span>
      ) : (
        '—'
      ),
  },
  // Dates go last, like every other list
  { key: 'lastUpdate', header: 'Last update', render: (s) => <span className="nowrap">{s.lastUpdate ? formatDateTime(s.lastUpdate) : '—'}</span> },
];

export function AdvisingStudentsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useSession();
  const [query, setQuery, clearQuery] = useQueryState();
  const criteria = { search: query.search, ...Object.fromEntries(FILTER_KEYS.map((k) => [k, query[k]])) };
  const { data: students, loading, error } = useLoad(() => api.get('/advising/students', criteria).then((d) => d.students), [JSON.stringify(criteria)]);
  const { data: advisors } = useLoad(() => api.get('/advising/advisors').then((d) => d.advisors), []);
  const paged = usePaged(students ?? [], query.page);
  const narrowed = Boolean(query.search) || FILTER_KEYS.some((k) => query[k]);
  const majors = [...new Set((students ?? []).map((s) => s.major))].sort();
  const onlyMine = query.advisor === String(user.id);

  // "Only my students" stays on until the advisor turns it off: the choice is remembered, so the
  // list opened again (Back, the menu, Home) still shows only their students
  const prefKey = `advising.onlyMine.${user.id}`;
  const rememberOnlyMine = (on) => {
    try {
      if (on) localStorage.setItem(prefKey, '1');
      else localStorage.removeItem(prefKey);
    } catch {
      // storage blocked: the toggle still works for this visit
    }
  };
  useEffect(() => {
    let remembered = false;
    try {
      remembered = localStorage.getItem(prefKey) === '1';
    } catch {
      remembered = false;
    }
    if (remembered && !query.advisor) setQuery({ advisor: user.id, page: query.page });
    // only when the page opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setAdvisor = (advisor) => {
    rememberOnlyMine(String(advisor) === String(user.id));
    setQuery({ advisor });
  };

  return (
    <>
      <PageHeader
        title="Advising students"
        subtitle={students ? `${students.length} ${students.length === 1 ? 'student' : 'students'}${narrowed ? ' match' : ''}` : 'Students who need an advised schedule.'}
        actions={
          // A toggle: stays on screen, filled while it is on; clicking again shows every student
          <Button
            variant={onlyMine ? 'primary' : 'secondary'}
            onClick={() => setAdvisor(onlyMine ? '' : user.id)}
            icon={onlyMine ? 'check' : 'advisor'}
            aria-pressed={onlyMine}
            data-testid="only-my-students"
          >
            Only my students
          </Button>
        }
      />
      {error && <Notice tone="danger">{error.message}</Notice>}
      <Panel padded={false}>
        <Toolbar>
          <SearchField value={query.search ?? ''} onChange={(search) => setQuery({ search })} placeholder="Search by name, student ID or email" />
          <FilterBar
            count={students ? students.length : undefined}
            noun="students"
            onClearAll={() => {
              rememberOnlyMine(false);
              clearQuery([...FILTER_KEYS, 'search']);
            }}
            filters={[
              <FilterSelect label="Status" value={query.status} onChange={(v) => setQuery({ status: v })} options={STATUSES.map((s) => ({ value: s, label: s }))} />,
              <FilterSelect label="Pending request" value={query.pendingType} onChange={(v) => setQuery({ pendingType: v })} options={Object.entries(PENDING).map(([value, label]) => ({ value, label }))} />,
              <FilterSelect label="Major" value={query.major} onChange={(v) => setQuery({ major: v })} options={(majors.length ? majors : ['CSEN', 'DMET']).map((m) => ({ value: m, label: m }))} />,
              <FilterSelect label="Advising reason" value={query.reason} onChange={(v) => setQuery({ reason: v })} options={Object.entries(REASON_LABELS).map(([value, label]) => ({ value, label }))} />,
              <FilterSelect
                label="Advisor"
                value={query.advisor}
                onChange={(v) => setAdvisor(v)}
                options={(advisors ?? []).map((a) => ({ value: a.id, label: String(a.id) === String(user.id) ? `${a.fullName} (you)` : a.fullName }))}
              />,
            ]}
          />
        </Toolbar>
        <DataTable
          label="Advising students"
          columns={COLUMNS}
          rows={paged.pageRows}
          rowKey={(s) => s.studentId}
          loading={loading && !students}
          onRowClick={(s) => navigate(`/advising/${s.studentId}`, { state: { fromList: location.search } })}
          empty={narrowed ? { icon: 'search', title: 'No students match' } : { icon: 'students', title: 'No advising students yet' }}
        />
        <Pagination {...paged} onPage={(page) => setQuery({ page })} noun="students" />
      </Panel>
    </>
  );
}
