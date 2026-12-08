// Student clashes (administrator, coordinator): the registered students who have two exams at the
// same time in a term's midterms or in its finals, each on its own tab. Advising students get a
// clash case (a choice to make) when the schedule is published; normal students are listed too.
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { TermSelect, useTerms } from '../../components/schedule/TermSelect.jsx';
import { Badge, DataTable, EmptyState, Notice, Panel, Tabs, Toolbar } from '../../components/ui';
import { examTime, formatDay } from './examFormat.js';
import './exams.css';

const KIND_TABS = [
  { id: 'midterm', label: 'Midterm clashes' },
  { id: 'final', label: 'Final clashes' },
];

export function StudentClashesPage() {
  const navigate = useNavigate();
  const { data: terms } = useTerms();
  const [query, setQuery] = useQueryState({ kind: 'midterm' });
  const termId = query.termId;
  const kind = query.kind === 'final' ? 'final' : 'midterm';
  const { data, error, loading } = useLoad(() => (termId ? api.get('/exams/clash-report', { termId, kind }).then((r) => r.data) : null), [termId, kind]);
  const rows = data?.studentClashes ?? [];
  const advising = rows.filter((c) => c.student?.studentType === 'advising').length;

  const columns = [
    { key: 'student', header: 'Student', render: (c) => <span className="cell-two"><strong>{c.student?.fullName ?? 'Unknown student'}</strong><span className="text-secondary">{c.student?.studentId}</span></span> },
    { key: 'type', header: 'Type', render: (c) => (c.student?.studentType === 'advising' ? <Badge tone="accent">Advising</Badge> : <Badge>Normal</Badge>) },
    { key: 'exams', header: 'Exams at the same time', render: (c) => <strong>{c.exams.map((e) => e.courseCode).join(' and ')}</strong> },
    { key: 'day', header: 'Day', render: (c) => <span className="cell-two"><span>{formatDay(c.exams[0].date, true)}</span><span className="text-secondary">{examTime(c.exams[0])}</span></span> },
  ];

  return (
    <>
      <PageHeader title="Student clashes" subtitle="Registered students with two exams at the same time, midterms and finals apart." />
      <Toolbar>
        <TermSelect terms={terms} loading={loading && !data} />
      </Toolbar>
      <Tabs tabs={KIND_TABS} value={kind} onChange={(id) => setQuery({ kind: id })} />
      {error && <Notice tone="danger">{error.message}</Notice>}
      {data && rows.length > 0 && (
        <Notice tone="info">
          {data.published
            ? `The ${kind === 'final' ? 'finals' : 'midterms'} are published: the ${advising} advising student${advising === 1 ? ' was' : 's were'} asked to choose how to sit the clashing exams (see Exam clashes).`
            : `Not published yet. Publishing asks the ${advising} advising student${advising === 1 ? '' : 's'} and their advisors to choose how to sit the clashing exams. A safe swap on the Exam schedule may solve a clash first.`}
        </Notice>
      )}
      {data && !rows.length ? (
        <Panel>
          <EmptyState icon="exam" title={`No ${kind} clashes`}>
            No registered student has two {kind === 'final' ? 'finals' : 'midterms'} at the same time.
          </EmptyState>
        </Panel>
      ) : (
        <DataTable
          label={KIND_TABS.find((t) => t.id === kind).label}
          columns={columns}
          rows={rows}
          loading={loading && !data}
          rowKey={(c) => `${c.student?.id}-${c.exams.map((e) => e.id).join()}`}
          onRowClick={(c) => c.student && navigate(`/exam-timetable/${c.student.id}?termId=${termId}`)}
        />
      )}
    </>
  );
}
