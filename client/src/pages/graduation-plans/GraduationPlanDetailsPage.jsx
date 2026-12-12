// Reqs 110, 113: one submitted graduation plan, opened from the Graduation plans list (read-only).
// While it is Submitted, the Coordinator accepts or rejects it with a response note.
import { useEffect, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useSession } from '../../session/SessionContext.jsx';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Button, ConfirmDialog, Field, Notice, Panel, Skeleton, TextArea, useToast } from '../../components/ui';
import { Bach, PlanView } from './GraduationPlanTab.jsx';
import { PlanSwitch } from './PlanSwitch.jsx';
import './graduationPlans.css';

export function GraduationPlanDetailsPage() {
  const { id } = useParams();
  const location = useLocation();
  const { user } = useSession();
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setPlan(null);
    setError('');
    api
      .get(`/graduation-plans/${id}`)
      .then((data) => !cancelled && setPlan(data.graduationPlan))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [id]);

  const back = { to: `/graduation-plans${location.state?.fromList ?? ''}`, label: 'Graduation plans' };

  return (
    <>
      <PageHeader
        title={plan ? `${plan.student.fullName} · ${plan.student.studentId}` : 'Graduation plan'}
        subtitle={plan && `Graduation plan · ${plan.student.major}`}
        back={back}
        actions={
          plan?.status === 'Accepted' && (
            <PlanSwitch current="accepted" studentId={plan.student.studentId} testId="graduation-plan-switch" />
          )
        }
      />
      {error && <Notice tone="danger">{error}</Notice>}
      {!error && !plan && <Skeleton width="100%" height="20rem" radius="var(--radius-lg)" />}
      {plan && (
        <div className="stack">
          {user?.role === 'coordinator' && plan.status === 'Submitted' && <DecisionPanel plan={plan} onDecided={setPlan} />}
          <PlanView plan={plan} testId="graduation-plan" />
        </div>
      )}
    </>
  );
}

// Req 113: accept (the student can complete the remaining requirements as planned) or reject
// (back to the Advisor to correct and resubmit), always with a response note
function DecisionPanel({ plan, onDecided }) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [confirming, setConfirming] = useState(null); // 'Accepted' | 'Rejected' | null
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function decide() {
    setSaving(true);
    setError('');
    try {
      const data = await api.post(`/graduation-plans/${plan.id}/decision`, {
        decision: confirming,
        responseNote: note.trim(),
      });
      toast.success(confirming === 'Accepted' ? 'Graduation plan accepted' : 'Graduation plan rejected');
      onDecided(data.graduationPlan);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
      setConfirming(null);
    }
  }

  const noteMissing = !note.trim();
  return (
    <Panel title="Decision">
      <div className="stack-sm">
        <Field label="Response note" hint="Required: the reason for your decision, shown to the Advisor">
          <TextArea rows={3} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
        </Field>
        {error && <Notice tone="danger"><Bach>{error}</Bach></Notice>}
        <div className="gplan-actions">
          <Button variant="destructive" onClick={() => setConfirming('Rejected')} disabled={noteMissing || saving}>
            Reject
          </Button>
          <Button variant="success" onClick={() => setConfirming('Accepted')} disabled={noteMissing || saving}>
            Accept
          </Button>
        </div>
      </div>
      <ConfirmDialog
        open={confirming === 'Accepted'}
        title="Accept graduation plan?"
        message="Accepting confirms that the student can complete the remaining graduation requirements as planned. The student will be able to see the plan."
        confirmLabel="Accept plan"
        loading={saving}
        onConfirm={decide}
        onCancel={() => setConfirming(null)}
      />
      <ConfirmDialog
        open={confirming === 'Rejected'}
        title="Reject graduation plan?"
        message="The plan goes back to the student's Advisor to correct and submit again."
        confirmLabel="Reject plan"
        destructive
        loading={saving}
        onConfirm={decide}
        onCancel={() => setConfirming(null)}
      />
    </Panel>
  );
}
