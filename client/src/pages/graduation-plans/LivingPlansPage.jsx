// The Living plans of an Advisor's students (extra feature): every student with an accepted
// graduation plan, most urgent first. A student who saved a recovery path waits for the Advisor to
// look at it; students off track are next. A row opens the student's Living plan.
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { DataTable, FilterBar, FilterSelect, Notice, Panel, PersonCell, StatusBadge, Toolbar } from '../../components/ui';
import './livingPlan.css';

const REASON = { failed: 'failed', notTaken: 'not taken', blocked: 'waiting' };

const SHOW = [
  { value: 'review', label: 'Path to look at' },
  { value: 'offTrack', label: 'Off track' },
  { value: 'late', label: 'Graduating later' },
  { value: 'onTrack', label: 'On track' },
];
const matches = (row, show) =>
  !show ||
  (show === 'review' && row.needsReview) ||
  (show === 'offTrack' && row.status === 'offTrack') ||
  (show === 'late' && !row.graduatesOnTime) ||
  (show === 'onTrack' && row.status === 'onTrack');

const COLUMNS = [
  {
    key: 'student',
    header: 'Student',
    render: (row) => <PersonCell name={row.fullName} detail={`${row.studentId} · semester ${row.currentSemester}`} />,
  },
  {
    key: 'status',
    header: 'Plan',
    render: (row) =>
      row.status === 'onTrack' ? (
        <StatusBadge status="On track" tone="success" />
      ) : (
        <span className="cell-two">
          <StatusBadge status="Off track" tone="warning" />
          <span className="text-secondary">
            {row.issues.map((i) => `${i.courseCode} ${REASON[i.reason]}${i.grade ? ` (${i.grade})` : ''}`).join(', ')}
          </span>
        </span>
      ),
  },
  {
    key: 'graduation',
    header: 'Graduation',
    render: (row) => (
      <span className="cell-two">
        <span>
          {row.lastSemester === row.plannedLastSemester
            ? `Semester ${row.lastSemester}`
            : `Semester ${row.plannedLastSemester} → ${row.lastSemester}`}
        </span>
        <span className="text-secondary">{row.graduatesOnTime ? 'On time' : 'Later than planned'}</span>
      </span>
    ),
  },
  {
    key: 'path',
    header: 'Recovery path',
    render: (row) => {
      if (row.status === 'onTrack') return <span className="text-secondary">Not needed</span>;
      if (row.needsReview) return <StatusBadge status="To look at" tone="info" />;
      if (row.acknowledgedAt) return <StatusBadge status={`Seen ${new Date(row.acknowledgedAt).toLocaleDateString()}`} tone="success" />;
      return <span className="text-secondary">Not chosen yet</span>;
    },
  },
];

export function LivingPlansPage() {
  const navigate = useNavigate();
  const [query, setQuery, clearQuery] = useQueryState();
  const { data: rows, loading, error } = useLoad(() => api.get('/plan-recovery/students').then((d) => d.students ?? []), []);
  const all = rows ?? [];
  const shown = all.filter((row) => matches(row, query.show));
  const count = (show) => all.filter((row) => matches(row, show)).length;

  return (
    <>
      <PageHeader
        title="Living plans"
        subtitle="Your students' accepted graduation plans compared with what really happened. The plans themselves never change."
      />
      {error && <Notice tone="danger">{error.message}</Notice>}
      {rows && (
        <div className="lp-tiles" role="group" aria-label="Summary">
          {SHOW.map((s) => (
            <button
              key={s.value}
              type="button"
              className={`lp-tile is-${s.value}`}
              aria-pressed={query.show === s.value}
              onClick={() => setQuery({ show: query.show === s.value ? '' : s.value })}
              data-testid={`living-plans-tile-${s.value}`}
            >
              <span className="lp-tile-count">{count(s.value)}</span>
              <span className="lp-tile-label">{s.label}</span>
            </button>
          ))}
        </div>
      )}
      <Panel padded={false}>
        <Toolbar>
          <FilterBar
            count={rows ? shown.length : undefined}
            noun="students"
            onClearAll={() => clearQuery(['show'])}
            filters={[
              <FilterSelect key="show" label="Show" value={query.show} onChange={(v) => setQuery({ show: v })} options={SHOW} />,
            ]}
          />
        </Toolbar>
        <DataTable
          label="Living plans"
          columns={COLUMNS}
          rows={shown}
          rowKey={(r) => r.studentId}
          loading={loading && !rows}
          onRowClick={(r) => navigate(`/living-plans/${r.studentId}`)}
          empty={
            query.show
              ? { icon: 'search', title: 'No students here' }
              : { icon: 'graduation', title: 'No accepted graduation plans yet', text: 'Students appear here once the Coordinator accepts their plan.' }
          }
        />
      </Panel>
    </>
  );
}
