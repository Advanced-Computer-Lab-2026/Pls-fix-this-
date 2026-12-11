// Exam clashes: the cases opened when a midterm or final schedule was published, midterms and finals
// apart. An advising student sees their own (advisors have no part). The coordinator sees only
// the back-to-back requests waiting for a decision, as cards to approve or turn down right there.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { useSession } from '../../session/SessionContext.jsx';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, DataTable, EmptyState, Notice, Panel, Tabs, useToast } from '../../components/ui';
import { CASE_STATUS, examList, formatDay } from './examFormat.js';
import { DecisionDialog, RequestCard } from './BackToBackRequest.jsx';
import './exams.css';

const KIND_TABS = [
  { id: 'midterm', label: 'Midterm clashes' },
  { id: 'final', label: 'Final clashes' },
];

const STATUSES = ['Open', 'Awaiting approval', 'Arranged', 'Resolved'];

export function ExamClashesPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useSession();
  const isStudent = user?.role === 'student';
  const isCoordinator = user?.role === 'coordinator';
  const [query, setQuery] = useQueryState({ status: 'all', kind: 'midterm' });
  const kind = query.kind === 'final' ? 'final' : 'midterm';
  const status = STATUSES.includes(query.status) ? query.status : 'all';
  const { data, error, loading, reload } = useLoad(() => api.get('/exams/clashes', { kind }).then((r) => r.data), [kind]);
  const [deciding, setDeciding] = useState(null); // { mode, clash }
  const [working, setWorking] = useState(false);

  const cases = data ?? [];
  const count = (s) => cases.filter((c) => c.status === s).length;
  const requests = cases.filter((c) => c.status === 'Awaiting approval');
  const shown = status === 'all' ? cases : cases.filter((c) => c.status === status);
  const statusTabs = [
    { id: 'all', label: `All (${cases.length})` },
    ...STATUSES.map((s) => ({ id: s, label: `${CASE_STATUS[s].label} (${count(s)})` })),
  ];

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

  const columns = [
    !isStudent && { key: 'student', header: 'Student', render: (c) => <span className="cell-two"><strong>{c.student.fullName}</strong><span className="text-secondary">{c.student.studentId}</span></span> },
    { key: 'exams', header: 'Exams', render: (c) => <span className="cell-two"><strong>{examList(c.exams)}</strong><span className="text-secondary">{c.term.name}</span></span> },
    { key: 'date', header: 'Day', render: (c) => formatDay(c.exams[0].date, true) },
    { key: 'deadline', header: 'Choose by', render: (c) => (c.status === 'Open' ? (c.choiceOpen ? formatDay(c.deadline) : <Badge tone="danger">Passed</Badge>) : '—') },
    { key: 'choice', header: 'Arrangement', wrap: true, render: (c) => (c.status === 'Resolved' ? 'No longer clash after a schedule change' : c.choice?.summary ?? '—') },
    { key: 'status', header: 'Status', render: (c) => <Badge tone={CASE_STATUS[c.status].tone}>{CASE_STATUS[c.status].label}</Badge> },
  ].filter(Boolean);

  if (isCoordinator) {
    return (
      <>
        <PageHeader
          title="Back-to-back requests"
          subtitle="Students who asked to sit their clashing exams one after the other in a supervised hall. Approve with a hall, or turn the request down."
        />
        <Tabs tabs={KIND_TABS.map((t) => ({ ...t, label: t.id === 'final' ? 'Finals' : 'Midterms' }))} value={kind} onChange={(id) => setQuery({ kind: id })} label="Midterms or finals" />
        {error && <Notice tone="danger">{error.message}</Notice>}
        {loading && !data ? (
          <Panel><p className="text-secondary">Loading requests…</p></Panel>
        ) : requests.length ? (
          <div className="b2b-list">
            {requests.map((c) => (
              <RequestCard
                key={c.id}
                clash={c}
                onApprove={(clash) => setDeciding({ mode: 'approve', clash })}
                onReject={(clash) => setDeciding({ mode: 'reject', clash })}
              />
            ))}
          </div>
        ) : (
          <Panel>
            <EmptyState icon="exam" title={`No ${kind} requests to decide`}>
              When a student asks for back-to-back {kind === 'final' ? 'finals' : 'midterms'}, the request shows here.
            </EmptyState>
          </Panel>
        )}
        <DecisionDialog mode={deciding?.mode} clash={deciding?.clash} working={working} onClose={() => setDeciding(null)} onSubmit={decide} />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Exam clashes"
        subtitle={isStudent
          ? 'Exams of yours at the same time. Choose how to sit them before the deadline.'
          : 'Advising students with two exams at the same time, and how each clash is solved.'}
      />
      <Tabs tabs={KIND_TABS} value={kind} onChange={(id) => setQuery({ kind: id })} label="Midterms or finals" />
      {error && <Notice tone="danger">{error.message}</Notice>}

      <Tabs tabs={statusTabs} value={status} onChange={(id) => setQuery({ status: id === 'all' ? '' : id })} variant="segmented" label="Status" />
      {!loading && data && !shown.length ? (
        <Panel>
          <EmptyState icon="exam" title={status === 'all' ? `No ${kind} clashes` : `No ${kind} clashes: ${CASE_STATUS[status].label.toLowerCase()}`}>
            {isStudent ? 'When a published exam schedule gives you two exams at the same time, it shows here.' : 'Clashes show here once a midterm or final schedule is published.'}
          </EmptyState>
        </Panel>
      ) : (
        <DataTable
          label="Exam clashes"
          columns={columns}
          rows={shown}
          loading={loading && !data}
          rowKey={(c) => c.id}
          onRowClick={(c) => navigate(`/exam-clashes/${c.id}`)}
        />
      )}

      <DecisionDialog mode={deciding?.mode} clash={deciding?.clash} working={working} onClose={() => setDeciding(null)} onSubmit={decide} />
    </>
  );
}
