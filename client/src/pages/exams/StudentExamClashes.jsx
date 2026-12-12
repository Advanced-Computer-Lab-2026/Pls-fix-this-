// The student's Exam clashes page: the clash and the ways to sit it on top, the exam calendar below.
// Pressing a way tries it on the calendar; nothing is sent until the student confirms it.
// Back-to-back waits for the coordinator's approval; the alternatives are arranged at once.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, Button, ConfirmDialog, EmptyState, Field, Notice, Panel, Skeleton, Tabs, TextArea, useToast } from '../../components/ui';
import { ClashCalendar } from './ClashCalendar.jsx';
import { clockTime, toMinutes } from './examCalendar.js';
import { CASE_STATUS, examList, formatDay, hours, withDays } from './examFormat.js';

const NAME = { midterm: 'midterms', final: 'finals' };
const COUNT = { 2: 'Two', 3: 'Three', 4: 'Four' };
const NOTHING_TRIED = { caseId: null, planId: null };
const NO_PLANS = [];

// What a way is called, where it puts the exams, and the button that confirms it
function planText(plan, clash) {
  const together = plan.backToBack && `${hours(plan.totalMinutes)} in one hall`;
  if (!plan.moved.length && plan.backToBack) {
    return { name: 'Sit them back-to-back', when: `${formatDay(clash.exams[0].date, true)}, ${together}`, confirm: 'Ask for back-to-back' };
  }
  const moved = plan.moved.map((m) => m.courseCode).join(' and ');
  const where = plan.moved.map((m) => {
    const day = formatDay(m.date, true);
    if (!m.startTime) return `${day}, the day of its final`;
    const start = toMinutes(m.startTime);
    const time = `${clockTime(start)}${m.durationMinutes ? ` – ${clockTime(start + m.durationMinutes)}` : ''}`;
    return m.kind === 'makeup' ? `Make-up on ${day}, ${time}` : `${day}, ${time}, before its final`;
  });
  return {
    name: moved ? `Move ${moved}` : 'Move an exam',
    when: [...where, plan.backToBack && `${plan.backToBack.join(' and ')} back-to-back, ${together}`].filter(Boolean).join('. '),
    confirm: plan.needsApproval ? 'Ask for approval' : `Move ${moved}`,
  };
}

// The exams of a clash from the earliest, so their names and colours keep one order on the page
const inOrder = (c) => ({ ...c, exams: [...c.exams].sort((a, b) => a.startTime.localeCompare(b.startTime) || a.courseCode.localeCompare(b.courseCode)) });

function subtitleOf(cases, kind) {
  const open = cases.filter((c) => c.status === 'Open');
  const name = NAME[kind];
  if (open.length > 1) return `${open.length} clashes in your ${name}. Choose how to sit each one before its deadline.`;
  if (open.length) {
    const [c] = open;
    return `${COUNT[c.exams.length] ?? c.exams.length} of your ${name} are at the same time. ${c.choiceOpen ? `Choose how to sit them by ${formatDay(c.deadline, true)}.` : 'The deadline to choose has passed.'}`;
  }
  if (cases.some((c) => c.status === 'Awaiting approval')) return `You asked to sit your ${name} back-to-back.`;
  return cases.length ? `None of your ${name} are at the same time now.` : 'Exams of yours at the same time, and how you will sit them.';
}

// One line under the clash's name: what the student should know or do now
function stateText(c) {
  if (c.status === 'Open') {
    return c.choiceOpen
      ? `${formatDay(c.exams[0].date, true)}. Try a way on the calendar.`
      : `The deadline (${formatDay(c.deadline, true)}) has passed. Please contact the coordinator.`;
  }
  if (c.status === 'Awaiting approval') return 'Waiting for the coordinator to approve back-to-back and choose the hall.';
  if (c.status === 'Resolved') return 'The exam schedule changed, so these exams are no longer at the same time.';
  return withDays(c.choice.summary) + (c.decision ? `, in ${c.decision.hall}. ${c.decision.firstCourseCode} comes first.` : '.');
}

export function StudentExamClashes() {
  const toast = useToast();
  const [query, setQuery] = useQueryState();
  const { data: cases, error, setData: setCases } = useLoad(() => api.get('/exams/clashes').then((r) => r.data), []);
  const [tried, setTried] = useState(NOTHING_TRIED);
  const [note, setNote] = useState('');
  const [working, setWorking] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);

  // The page opens on the clash that needs a choice, whichever kind it is
  const needsChoice = (c) => c.canChoose;
  const isOpen = (c) => c.status === 'Open';
  const all = (cases ?? []).filter((c) => c.exams.length > 0).map(inOrder);
  const kind = NAME[query.kind]
    ? query.kind
    : (all.find((c) => c.id === query.clash) ?? all.find(needsChoice) ?? all.find(isOpen) ?? all[0])?.kind ?? 'midterm';
  const ofKind = all.filter((c) => c.kind === kind);
  const selected = ofKind.find((c) => c.id === query.clash) ?? ofKind.find(needsChoice) ?? ofKind.find(isOpen) ?? ofKind.at(-1) ?? null;
  const termId = selected?.term.id;
  const canChoose = Boolean(selected?.canChoose);

  const timetable = useLoad(() => (termId ? api.get('/exams/timetable', { termId }).then((r) => r.data) : null), [termId]);
  const details = useLoad(() => (canChoose ? api.get(`/exams/clashes/${selected.id}`).then((r) => r.data) : null), [selected?.id, canChoose]);
  const plans = canChoose && details.data?.id === selected.id ? details.data.plans : NO_PLANS;
  const plan = (tried.caseId === selected?.id && plans.find((p) => p.id === tried.planId)) || null;
  const severalTerms = new Set(ofKind.map((c) => c.term.id)).size > 1;
  // The timetable is of the selected clash's term; while another term's loads, the old one is not shown
  const exams = timetable.data?.term.id === termId ? timetable.data : null;

  // The answer holds the clash as it is now, so the calendar stays where the tried way put it
  async function act(request, message) {
    setWorking(true);
    try {
      const { data } = await request();
      setCases((list) => list.map((c) => (c.id === data.id ? data : c)));
      setTried(NOTHING_TRIED);
      setNote('');
      setQuery({ kind, clash: data.id }); // stay on this clash, even if another one still needs a choice
      timetable.reload();
      toast.success(message(data));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setWorking(false);
      setWithdrawing(false);
    }
  }

  const choose = () =>
    act(
      () => api.post(`/exams/clashes/${selected.id}/choice`, { planId: plan.id, note: plan.needsApproval ? note : '' }),
      (c) => (c.status === 'Arranged' ? 'Arranged. A confirmation email is on its way.' : 'Sent to the coordinator for approval.')
    );

  const kindTabs = Object.keys(NAME).map((id) => ({
    id,
    label: id === 'final' ? 'Finals' : 'Midterms',
    count: all.filter((c) => c.kind === id && isOpen(c)).length || undefined,
  }));
  const problem = error ?? timetable.error ?? (canChoose ? details.error : null);
  const loading = !problem && (!cases || Boolean(selected && !exams));

  return (
    <div className="clash-page">
      <PageHeader
        title="Exam clashes"
        subtitle={subtitleOf(ofKind, kind)}
        actions={<Button icon="terms" to={termId ? `/my-exams?termId=${termId}` : '/my-exams'}>My exams</Button>}
      />
      <Tabs tabs={kindTabs} value={kind} onChange={(id) => setQuery({ kind: id, clash: '' })} label="Midterms or finals" />
      {problem && <Notice tone="danger">{problem.message}</Notice>}
      {loading && <Skeleton width="100%" height="24rem" />}

      {cases && !selected && (
        <Panel>
          <EmptyState icon="exam" title={`No ${kind} clashes`}>
            When a published exam schedule gives you two exams at the same time, it shows here on a calendar.
          </EmptyState>
        </Panel>
      )}

      {!loading && selected && (
        <section className="panel clash-solve" aria-label="Solve the clash">
          {ofKind.length > 1 && (
            <div className="clash-cases" role="group" aria-label="Your clashes">
              {ofKind.map((c) => (
                <button key={c.id} type="button" className="clash-case" aria-pressed={c.id === selected.id} onClick={() => setQuery({ kind, clash: c.id })}>
                  <strong>{examList(c.exams)}</strong>
                  <Badge tone={CASE_STATUS[c.status].tone}>{CASE_STATUS[c.status].label}</Badge>
                  {severalTerms && <span className="text-secondary">{c.term.name}</span>}
                </button>
              ))}
            </div>
          )}
          <div className="clash-solve-row">
            <div className="clash-solve-text">
              <h2 className="text-title3">{examList(selected.exams)}{selected.status === 'Open' ? ' clash' : ''}</h2>
              {ofKind.length === 1 && selected.status !== 'Open' && <Badge tone={CASE_STATUS[selected.status].tone}>{CASE_STATUS[selected.status].label}</Badge>}
              <p className="text-callout text-secondary">{stateText(selected)}</p>
            </div>
            {plans.map((p) => {
              const text = planText(p, selected);
              const on = plan?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  className="clash-way"
                  aria-pressed={on}
                  disabled={!p.valid || working}
                  onClick={() => setTried({ caseId: selected.id, planId: on ? null : p.id })}
                >
                  <strong>{text.name}</strong>
                  <span>{p.valid ? text.when : `Not possible. ${withDays(p.blockers.join('. '))}`}</span>
                </button>
              );
            })}
            {plans.length > 0 && (
              <Button variant="primary" onClick={choose} disabled={!plan} loading={working}>{plan ? planText(plan, selected).confirm : 'Pick a way first'}</Button>
            )}
            {!canChoose && (
              <div className="clash-solve-actions">
                {selected.canWithdraw && <Button onClick={() => setWithdrawing(true)}>Withdraw the request</Button>}
                <Button to={`/exam-clashes/${selected.id}`}>Details</Button>
              </div>
            )}
          </div>
          {plan && (plan.needsApproval || plan.warnings.length > 0) && (
            <div className="clash-know">
              {plan.needsApproval && <p>The coordinator approves it, and picks the hall and which exam comes first.</p>}
              {plan.warnings.map((w) => <p key={w}>{withDays(w)}.</p>)}
              {plan.needsApproval && (
                <Field label="Note to the coordinator" optional>
                  <TextArea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
                </Field>
              )}
            </div>
          )}
        </section>
      )}

      {selected && exams && (
        <ClashCalendar
          key={`${kind}-${termId}`}
          kind={kind}
          rows={exams.rows}
          cases={all.filter((c) => c.term.id === termId)}
          selected={selected}
          plans={plans}
          tried={plan}
          today={exams.today}
          view={query.view === 'week' ? 'week' : 'month'}
          onView={(view) => setQuery({ view: view === 'week' ? 'week' : '' })}
        />
      )}

      <ConfirmDialog
        open={withdrawing}
        title="Withdraw the back-to-back request?"
        message="The clash opens again, so another way can be chosen before the deadline."
        confirmLabel="Withdraw"
        loading={working}
        onConfirm={() => act(() => api.patch(`/exams/clashes/${selected.id}/withdraw`), () => 'Request withdrawn. Choose again before the deadline.')}
        onCancel={() => setWithdrawing(false)}
      />
    </div>
  );
}
