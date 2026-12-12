// Student clashes (administrator): the registered students who have two exams at the same time in a
// term's midterms or in its finals, each on its own tab. The calendar shows the exams that clash and
// how many students have each clash; pressing one lists only its students. Advising students get a
// clash case (a choice to make) when the schedule is published. Normal students have no exam clashes.
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { TermSelect, useTerms } from '../../components/schedule/TermSelect.jsx';
import { Button, DataTable, EmptyState, Notice, Panel, Skeleton, Tabs, Toolbar } from '../../components/ui';
import { StaffExamCalendar } from './StaffExamCalendar.jsx';
import { groupClashes } from './examCalendar.js';
import { examList, examTime, formatDay } from './examFormat.js';
import './exams.css';

const KIND_TABS = [
  { id: 'midterm', label: 'Midterm clashes' },
  { id: 'final', label: 'Final clashes' },
];

// From the first exam's start to the last one's end (they may only partly share their time)
const clashTime = (exams) => examTime({
  startTime: exams.map((e) => e.startTime).sort()[0],
  endTime: exams.map((e) => e.endTime).sort().at(-1),
});

export function StudentClashesPage() {
  const navigate = useNavigate();
  const { data: terms } = useTerms();
  const [query, setQuery] = useQueryState({ kind: 'midterm' });
  const termId = query.termId;
  const kind = query.kind === 'final' ? 'final' : 'midterm';
  const { data, error, loading } = useLoad(() => (termId ? api.get('/exams/clash-report', { termId, kind }).then((r) => r.data) : null), [termId, kind]);
  const [pickedId, setPickedId] = useState(null);
  const rows = useMemo(() => data?.studentClashes ?? [], [data]);
  const items = useMemo(() => groupClashes(rows).map((g) => ({
    ...g, tone: 'clash', count: g.people.length, about: `${examList(g.exams)}, ${g.people.length} student${g.people.length === 1 ? '' : 's'}`,
  })), [rows]);
  const tags = useMemo(() => new Map(items.map((i) => [i.date, { text: 'Clash', tone: 'clash' }])), [items]);
  const picked = items.find((i) => i.id === pickedId) ?? null;
  const advising = new Set(rows.map((c) => c.student?.id)).size;

  const columns = [
    { key: 'student', header: 'Student', render: (c) => <span className="cell-two"><strong>{c.student?.fullName ?? 'Unknown student'}</strong><span className="text-secondary">{c.student?.studentId}</span></span> },
    { key: 'advisor', header: 'Advisor', render: (c) => c.student?.advisor?.fullName ?? '—' },
    { key: 'exams', header: 'Exams at the same time', render: (c) => <strong>{examList(c.exams)}</strong> },
    { key: 'day', header: 'Day', render: (c) => <span className="cell-two"><span>{formatDay(c.exams[0].date, true)}</span><span className="text-secondary">{clashTime(c.exams)}</span></span> },
  ];

  return (
    <div className="clash-page">
      <PageHeader
        title="Student clashes"
        subtitle="Advising students with two exams at the same time, midterms and finals apart."
        back={{ to: termId ? `/exam-schedule?termId=${termId}&kind=${kind}` : '/exam-schedule', label: 'Exam schedule' }}
      />
      <Toolbar>
        <TermSelect terms={terms} loading={loading && !data} />
      </Toolbar>
      <Tabs tabs={KIND_TABS} value={kind} onChange={(id) => { setPickedId(null); setQuery({ kind: id }); }} />
      {error && <Notice tone="danger">{error.message}</Notice>}
      {data && rows.length > 0 && (
        <Notice tone="info">
          {data.published
            ? `The ${kind === 'final' ? 'finals' : 'midterms'} are published: the ${advising} advising student${advising === 1 ? ' was' : 's were'} asked to choose how to sit the clashing exams.`
            : `Not published yet. Publishing asks the ${advising} advising student${advising === 1 ? '' : 's'} to choose how to sit the clashing exams. A safe swap on the Exam schedule may solve a clash first.`}
        </Notice>
      )}
      {loading && !data && <Skeleton width="100%" height="24rem" />}
      {data && !rows.length && (
        <Panel>
          <EmptyState icon="exam" title={`No ${kind} clashes`}>
            No registered student has two {kind === 'final' ? 'finals' : 'midterms'} at the same time.
          </EmptyState>
        </Panel>
      )}
      {rows.length > 0 && (
        <>
          <StaffExamCalendar
            key={`${termId}-${kind}`}
            items={items}
            tags={tags}
            noun="clash"
            plural="clashes"
            perRow={1}
            hint="The number is how many students have the clash. Press it to see only them."
            picked={picked?.id ?? null}
            onPick={setPickedId}
            view={query.view === 'week' ? 'week' : 'month'}
            onView={(view) => setQuery({ view: view === 'week' ? 'week' : '' })}
          />
          <div className="exam-filter">
            <h2 className="text-title3">{picked ? `Students with ${examList(picked.exams)}` : 'All students with a clash'}</h2>
            {picked && <Button size="sm" onClick={() => setPickedId(null)}>Show all</Button>}
          </div>
          <DataTable
            label={KIND_TABS.find((t) => t.id === kind).label}
            columns={columns}
            rows={picked ? picked.people : rows}
            rowKey={(c) => `${c.student?.id}-${c.exams.map((e) => e.id).join()}`}
            onRowClick={(c) => c.student && navigate(`/exam-timetable/${c.student.id}?termId=${termId}`)}
          />
        </>
      )}
    </div>
  );
}
