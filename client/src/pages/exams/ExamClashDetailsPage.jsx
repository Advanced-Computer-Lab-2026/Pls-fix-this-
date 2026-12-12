// One exam clash: the clashing exams and the ways to sit them, each checked against the student's
// other exams. The student chooses one; back-to-back waits for the coordinator,
// who assigns the hall and the order, or turns it down. The alternatives are arranged at once. The
// calendar shows where the exams are, and where the way being looked at would put them.
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useSession } from '../../session/SessionContext.jsx';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Badge, Button, ConfirmDialog, DescriptionList, Field, Notice, Panel, Skeleton, TextArea, useToast,
} from '../../components/ui';
import { ClashCalendar } from './ClashCalendar.jsx';
import { DecisionDialog, RequestCard } from './BackToBackRequest.jsx';
import { CASE_STATUS, KIND_LABEL, ROLE_LABEL, examList, examTime, formatDay, hours, time12, when } from './examFormat.js';
import './exams.css';

export function ExamClashDetailsPage() {
  const { id } = useParams();
  const { user } = useSession();
  const toast = useToast();
  const { data: clash, error, loading, setData } = useLoad(() => api.get(`/exams/clashes/${id}`).then((r) => r.data), [id]);
  const [planId, setPlanId] = useState('');
  const [note, setNote] = useState('');
  const [working, setWorking] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [deciding, setDeciding] = useState(null); // 'approve' | 'reject'

  const isCoordinator = user?.role === 'coordinator';
  // The student's other exams are on their own calendar; the coordinator sees only the clash
  const [view, setView] = useState('month');
  const termId = clash?.term.id;
  const timetable = useLoad(() => (user?.role === 'student' && termId ? api.get('/exams/timetable', { termId }).then((r) => r.data) : null), [termId, clash?.status]);
  const back = { to: '/exam-clashes', label: 'Exam clashes' };
  if (error) {
    return (
      <>
        <PageHeader title="Exam clash" back={back} />
        <Notice tone="danger">{error.message}</Notice>
      </>
    );
  }
  if (loading && !clash) {
    return (
      <>
        <PageHeader title="Exam clash" back={back} />
        <Skeleton width="100%" height="16rem" />
      </>
    );
  }

  async function act(request, success) {
    setWorking(true);
    try {
      const { data } = await request();
      setData(data);
      setPlanId('');
      setNote('');
      toast.success(success(data));
      return true;
    } catch (err) {
      toast.error(err.message);
      return false;
    } finally {
      setWorking(false);
    }
  }

  const choose = () =>
    act(
      () => api.post(`/exams/clashes/${id}/choice`, { planId, note }),
      (data) => (data.status === 'Arranged' ? 'Arranged. A confirmation email is on its way.' : 'Sent to the coordinator for approval.')
    );

  const status = CASE_STATUS[clash.status];
  const isStudent = user.role === 'student';
  const timetableLink = isStudent ? `/my-exams?termId=${clash.term.id}` : `/exam-timetable/${clash.student.id}?termId=${clash.term.id}`;

  return (
    <>
      <PageHeader
        title={`${KIND_LABEL[clash.kind]} clash: ${examList(clash.exams)}`}
        subtitle={isStudent ? clash.term.name : `${clash.student.fullName} (${clash.student.studentId}) · ${clash.term.name}`}
        back={back}
        actions={!isCoordinator && <Button icon="terms" to={timetableLink}>Exam timetable</Button>}
      />

      <div className="exam-stack">
      <Panel title="The clashing exams" actions={<Badge tone={status.tone}>{status.label}</Badge>}>
        <ul className={`exam-clash-exams${clash.status === 'Resolved' ? '' : ' is-clashing'}`}>
          {clash.exams.map((e) => (
            <li key={e.id}>
              <span className="exam-clash-course">
                <strong>{e.courseCode}</strong>
                <span className="text-secondary">{e.courseName}</span>
              </span>
              <span className="exam-clash-when">{formatDay(e.date, true)} · {examTime(e)} ({hours(e.durationMinutes)})</span>
            </li>
          ))}
        </ul>
        {clash.status === 'Open' && (
          <p className="text-callout">
            {clash.choiceOpen
              ? <>Choose how to sit them by <strong>{formatDay(clash.deadline, true)}</strong>.</>
              : <>The deadline ({formatDay(clash.deadline, true)}) has passed. Please contact the coordinator.</>}
          </p>
        )}
      </Panel>

      {clash.status === 'Resolved' && (
        <Notice tone="success" title="No longer a clash">
          The exam schedule changed on {when(clash.resolvedAt)} and these exams are no longer at the same time. Check the exam timetable for the new times.
        </Notice>
      )}

      {clash.status === 'Awaiting approval' && (
        <Panel title="Back-to-back request" description="Waiting for the coordinator to approve it and assign a hall.">
          <RequestCard
            clash={clash}
            showStudent={false}
            onApprove={() => setDeciding('approve')}
            onReject={() => setDeciding('reject')}
          />
          {clash.canWithdraw && (
            <div className="exam-actions">
              <Button onClick={() => setWithdrawing(true)}>Withdraw the request</Button>
            </div>
          )}
        </Panel>
      )}

      {clash.choice && clash.status === 'Arranged' && (
        <Panel title="Arranged">
          <DescriptionList
            columns={2}
            items={[
              { label: 'How the exams are sat', value: clash.choice.summary, wide: true },
              clash.decision && { label: 'Hall', value: clash.decision.hall },
              clash.decision && { label: 'First exam', value: clash.decision.firstCourseCode },
              { label: 'Chosen by', value: `${ROLE_LABEL[clash.choice.byRole]}, ${when(clash.choice.at)}` },
              clash.choice.note && { label: 'Note', value: clash.choice.note, wide: true },
              clash.decision?.note && { label: 'Coordinator’s note', value: clash.decision.note, wide: true },
            ]}
          />
          {clash.choice.moved?.map((m) => (
            <Notice key={m.course} tone="info" title={`${m.courseCode}: ${m.kind === 'alternate_midterm' ? 'alternate midterm' : 'make-up final'}`}>
              {m.kind === 'alternate_midterm'
                ? `On ${formatDay(m.date, true)}${m.startTime ? ` at ${time12(m.startTime)}` : ''}, the day of its final.`
                : `On ${formatDay(m.date, true)}${m.startTime ? ` at ${time12(m.startTime)}` : ''}, in the first week of next semester.`}
            </Notice>
          ))}
        </Panel>
      )}

      {clash.status === 'Open' && clash.plans.length > 0 && (
        <Panel
          title="Ways to sit these exams"
          description={clash.canChoose ? 'Each option is checked against the rest of the exam timetable.' : 'The student chooses one of these.'}
        >
          <div className="exam-plans" role="radiogroup" aria-label="Ways to sit these exams">
            {clash.plans.map((plan) => (
              <label key={plan.id} className={`exam-plan${plan.valid ? '' : ' is-blocked'}${planId === plan.id ? ' is-chosen' : ''}`}>
                <input
                  type="radio"
                  name="plan"
                  value={plan.id}
                  checked={planId === plan.id}
                  disabled={!plan.valid || !clash.canChoose}
                  onChange={() => setPlanId(plan.id)}
                />
                <span className="exam-plan-body">
                  <span className="exam-plan-title">
                    <strong>{plan.backToBack ? 'Back-to-back' : plan.moved.map((m) => (m.kind === 'alternate_midterm' ? `${m.courseCode} on its final day` : `${m.courseCode} in the make-up`)).join(', ')}</strong>
                    {plan.needsApproval && <Badge tone="warning">Needs the coordinator’s approval</Badge>}
                    {!plan.valid && <Badge tone="danger">Not possible</Badge>}
                  </span>
                  <span className="text-callout">{plan.summary}</span>
                  {plan.backToBack && <span className="text-footnote text-secondary">{hours(plan.totalMinutes)} in a supervised hall, with no break outside.</span>}
                  {plan.blockers.map((b) => <span key={b} className="exam-plan-blocker">{b}</span>)}
                  {plan.warnings.map((w) => <span key={w} className="exam-plan-warning">{w}</span>)}
                </span>
              </label>
            ))}
          </div>
          {clash.canChoose && (
            <>
              <Field label="Note" optional>
                <TextArea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything the coordinator should know" />
              </Field>
              <div className="exam-actions">
                <Button variant="primary" onClick={choose} disabled={!planId} loading={working}>Choose</Button>
              </div>
            </>
          )}
        </Panel>
      )}

      {clash.exams.length > 0 && (
        <ClashCalendar
          kind={clash.kind}
          rows={timetable.data?.rows ?? clash.exams}
          cases={[clash]}
          selected={clash}
          plans={clash.plans}
          tried={clash.plans.find((p) => p.id === planId) ?? null}
          today={timetable.data?.today ?? new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date())}
          view={view}
          onView={setView}
        />
      )}
      </div>

      <ConfirmDialog
        open={withdrawing}
        title="Withdraw the back-to-back request?"
        message="The clash opens again, so another way can be chosen before the deadline."
        confirmLabel="Withdraw"
        loading={working}
        onConfirm={async () => {
          if (await act(() => api.patch(`/exams/clashes/${id}/withdraw`), () => 'Request withdrawn. Choose again before the deadline.')) setWithdrawing(false);
        }}
        onCancel={() => setWithdrawing(false)}
      />
      <DecisionDialog
        mode={deciding}
        clash={clash}
        working={working}
        onClose={() => setDeciding(null)}
        onSubmit={async (body) => {
          const ok = await act(
            () => api.patch(`/exams/clashes/${id}/decision`, body),
            () => (body.decision === 'approve' ? 'Approved. The student is emailed the arrangement.' : 'Not approved. The student is told to choose again.')
          );
          if (ok) setDeciding(null);
        }}
      />
    </>
  );
}
