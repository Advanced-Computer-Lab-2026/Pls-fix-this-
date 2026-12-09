// The Living plans of an Advisor's students (extra feature): the students who went off their
// accepted graduation plan, most urgent first (a saved path to look at, then graduating later).
// Students still on track are not listed. A row opens the student's Living plan.
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { DataTable, FilterBar, FilterSelect, Notice, Panel, PersonCell, SearchField, StatusBadge, Toolbar } from '../../components/ui';
import './livingPlan.css';

const REASON = { failed: 'failed', notTaken: 'not taken', blocked: 'waiting' };

// The filters, each narrowing the list on its own
const GRADUATION = [
  { value: 'onTime', label: 'On time' },
  { value: 'late', label: 'Later than planned' },
];
const PATH = [
  { value: 'review', label: 'To look at' },
  { value: 'seen', label: 'Seen' },
  { value: 'notChosen', label: 'Not chosen yet' },
];
const pathOf = (row) => (row.needsReview ? 'review' : row.acknowledgedAt ? 'seen' : 'notChosen');

// The summary tiles are shortcuts: each one sets one of the filters above
const TILES = [
  { id: 'review', label: 'Path to look at', key: 'path', value: 'review' },
  { id: 'notChosen', label: 'Not chosen yet', key: 'path', value: 'notChosen' },
  { id: 'seen', label: 'Seen', key: 'path', value: 'seen' },
  { id: 'late', label: 'Graduating later', key: 'graduation', value: 'late' },
];
const FILTER_KEYS = ['search', 'graduation', 'path', 'semester'];

const matches = (row, f) => {
  const search = (f.search ?? '').trim().toLowerCase();
  return (
    (!search || row.fullName.toLowerCase().includes(search) || row.studentId.toLowerCase().includes(search)) &&
    (!f.graduation || (f.graduation === 'late' ? !row.graduatesOnTime : row.graduatesOnTime)) &&
    (!f.path || pathOf(row) === f.path) &&
    (!f.semester || String(row.currentSemester) === f.semester)
  );
};

const COLUMNS = [
  {
    key: 'student',
    header: 'Student',
    render: (row) => <PersonCell name={row.fullName} detail={`${row.studentId} · semester ${row.currentSemester}`} />,
  },
  {
    key: 'status',
    header: 'What went off plan',
    render: (row) => (
      <span className="text-secondary">
        {row.issues.map((i) => `${i.courseCode} ${REASON[i.reason]}${i.grade ? ` (${i.grade})` : ''}`).join(', ')}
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
      if (row.needsReview) return <StatusBadge status="To look at" tone="accent" />;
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
  const shown = all.filter((row) => matches(row, query));
  const semesters = [...new Set(all.map((r) => r.currentSemester))].sort((a, b) => a - b);
  const filtered = FILTER_KEYS.some((k) => query[k]);

  return (
    <>
      <PageHeader
        title="Living plans"
        subtitle="Your students who went off their accepted graduation plan, and the path they chose back. The plans themselves never change."
      />
      {error && <Notice tone="danger">{error.message}</Notice>}
      {rows && (
        <div className="lp-tiles" role="group" aria-label="Summary">
          {TILES.map((t) => {
            const on = query[t.key] === t.value;
            return (
              <button
                key={t.id}
                type="button"
                className={`lp-tile is-${t.id}`}
                aria-pressed={on}
                onClick={() => setQuery({ [t.key]: on ? '' : t.value })}
                data-testid={`living-plans-tile-${t.id}`}
              >
                <span className="lp-tile-count">{all.filter((row) => matches(row, { [t.key]: t.value })).length}</span>
                <span className="lp-tile-label">{t.label}</span>
              </button>
            );
          })}
        </div>
      )}
      <Panel padded={false}>
        <Toolbar>
          <SearchField value={query.search ?? ''} onChange={(search) => setQuery({ search })} placeholder="Search by name or student ID" />
          <FilterBar
            count={rows ? shown.length : undefined}
            noun="students"
            onClearAll={() => clearQuery(FILTER_KEYS.filter((k) => k !== 'search'))}
            filters={[
              <FilterSelect key="graduation" label="Graduation" value={query.graduation} onChange={(v) => setQuery({ graduation: v })} options={GRADUATION} />,
              <FilterSelect key="path" label="Recovery path" value={query.path} onChange={(v) => setQuery({ path: v })} options={PATH} />,
              <FilterSelect
                key="semester"
                label="Semester"
                value={query.semester}
                onChange={(v) => setQuery({ semester: v })}
                options={semesters.map((s) => ({ value: String(s), label: `Semester ${s}` }))}
              />,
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
            filtered
              ? { icon: 'search', title: 'No students match', text: 'Try another search or clear the filters.' }
              : { icon: 'graduation', title: 'Every student is on track', text: 'Students appear here when something goes off their accepted graduation plan.' }
          }
        />
      </Panel>
    </>
  );
}
