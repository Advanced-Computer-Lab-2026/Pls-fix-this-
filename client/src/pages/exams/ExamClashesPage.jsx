// Exam clashes. An advising student sees their own on a calendar (StudentExamClashes). The
// coordinator sees the back-to-back requests: on the calendar the halls asked for (amber: waiting,
// green: approved), then a card for each request to approve or turn down right there. Normal students
// and advisors have no part; the administrator has the Student clashes page.
import { useMemo, useState } from 'react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { useSession } from '../../session/SessionContext.jsx';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Button, EmptyState, Notice, Panel, Skeleton, Tabs, useToast } from '../../components/ui';
import { DecisionDialog, RequestCard } from './BackToBackRequest.jsx';
import { StaffExamCalendar } from './StaffExamCalendar.jsx';
import { StudentExamClashes } from './StudentExamClashes.jsx';
import { groupClashes } from './examCalendar.js';
import { examList } from './examFormat.js';
import './exams.css';

const KIND_TABS = [
  { id: 'midterm', label: 'Midterms' },
  { id: 'final', label: 'Finals' },
];

export function ExamClashesPage() {
  const { user } = useSession();
  return user?.role === 'student' ? <StudentExamClashes /> : <BackToBackRequests />;
}

function BackToBackRequests() {
  const toast = useToast();
  const [query, setQuery] = useQueryState({ kind: 'midterm' });
  const kind = query.kind === 'final' ? 'final' : 'midterm';
  const { data, error, reload } = useLoad(() => api.get('/exams/clashes').then((r) => r.data), []);
  const [pickedId, setPickedId] = useState(null);
  const [deciding, setDeciding] = useState(null); // { mode, clash }
  const [working, setWorking] = useState(false);

  // A solved clash (the schedule changed) needs no hall
  const all = useMemo(() => (data ?? []).filter((c) => ['Awaiting approval', 'Arranged'].includes(c.status) && c.exams.length > 0), [data]);
  const waiting = all.filter((c) => c.kind === kind && c.status === 'Awaiting approval');
  const items = useMemo(() => groupClashes(all.filter((c) => c.kind === kind), (c) => (c.status === 'Arranged' ? 'approved' : 'waiting')).map((g) => ({
    ...g,
    tone: g.state === 'approved' ? 'moved' : 'waiting',
    count: g.people.length,
    about: `${examList(g.exams)} back-to-back, ${g.people.length} student${g.people.length === 1 ? '' : 's'}, ${g.state === 'approved' ? 'approved' : 'waiting for you'}`,
  })), [all, kind]);
  const tags = useMemo(() => {
    const days = new Map();
    for (const i of items) if (i.state === 'waiting' || !days.has(i.date)) days.set(i.date, i.state === 'waiting' ? { text: 'Waiting for you', tone: 'waiting' } : { text: 'Approved', tone: 'moved' });
    return days;
  }, [items]);
  const picked = items.find((i) => i.id === pickedId) ?? null;
  const shown = picked ? picked.people : waiting;
  const tabs = KIND_TABS.map((t) => ({ ...t, count: all.filter((c) => c.kind === t.id && c.status === 'Awaiting approval').length || undefined }));

  async function decide(body) {
    setWorking(true);
    try {
      await api.patch(`/exams/clashes/${deciding.clash.id}/decision`, body);
      toast.success(body.decision === 'approve'
        ? `Approved for ${deciding.clash.student.fullName}. They are emailed the arrangement.`
        : `Not approved. ${deciding.clash.student.fullName} is told to choose again.`);
      setDeciding(null);
      reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setWorking(false);
    }
  }

  return (
    <div className="clash-page">
      <PageHeader
        title="Back-to-back requests"
        subtitle="Students who asked to sit their clashing exams one after the other in a supervised hall. Approve with a hall, or turn the request down."
      />
      <Tabs tabs={tabs} value={kind} onChange={(id) => { setPickedId(null); setQuery({ kind: id }); }} label="Midterms or finals" />
      {error && <Notice tone="danger">{error.message}</Notice>}
      {!data && !error && <Skeleton width="100%" height="24rem" />}
      {data && !items.length && (
        <Panel>
          <EmptyState icon="exam" title={`No ${kind} requests to decide`}>
            When a student asks for back-to-back {kind === 'final' ? 'finals' : 'midterms'}, the request shows here.
          </EmptyState>
        </Panel>
      )}
      {items.length > 0 && (
        <>
          <StaffExamCalendar
            key={kind}
            items={items}
            tags={tags}
            noun="hall"
            perRow={1}
            hint="Amber waits for you, green is approved. The number is how many students. Press one to see only them."
            picked={picked?.id ?? null}
            onPick={setPickedId}
            view={query.view === 'week' ? 'week' : 'month'}
            onView={(view) => setQuery({ view: view === 'week' ? 'week' : '' })}
          />
          <div className="exam-filter">
            <h2 className="text-title3">
              {picked ? `${examList(picked.exams)}${picked.state === 'approved' ? ', approved' : ''}` : waiting.length ? 'Waiting for you' : 'Nothing is waiting for you'}
            </h2>
            {picked && <Button size="sm" onClick={() => setPickedId(null)}>Show all waiting</Button>}
          </div>
          {shown.length > 0 && (
            <div className="b2b-list">
              {shown.map((c) => (
                <RequestCard
                  key={c.id}
                  clash={c}
                  onApprove={(clash) => setDeciding({ mode: 'approve', clash })}
                  onReject={(clash) => setDeciding({ mode: 'reject', clash })}
                />
              ))}
            </div>
          )}
        </>
      )}
      <DecisionDialog mode={deciding?.mode} clash={deciding?.clash} working={working} onClose={() => setDeciding(null)} onSubmit={decide} />
    </div>
  );
}
