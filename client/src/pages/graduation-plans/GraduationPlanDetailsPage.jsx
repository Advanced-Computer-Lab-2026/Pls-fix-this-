// Reqs 110, 113: one submitted graduation plan, opened from the Graduation plans list (read-only).
// While it is Submitted, the Coordinator accepts or rejects it with a response note.
import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useSession } from '../../session/SessionContext.jsx';
import { Button, ConfirmDialog, Icon, Spinner, useToast } from '../../components/ui';
import { PlanView } from './GraduationPlanTab.jsx';
import '../students/students.css';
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

  return (
    <div className="page" data-testid="graduation-plan-details-page">
      <Link
        to={`/graduation-plans${location.state?.fromList ?? ''}`}
        className="student-back"
        data-testid="graduation-plan-back"
      >
        <Icon name="chevronLeft" size={16} />
        Graduation plans
      </Link>
      {error && (
        <p role="alert" className="notice notice-danger" data-testid="graduation-plan-details-error">
          {error}
        </p>
      )}
      {!error && !plan && <Spinner label="Loading graduation plan" />}
      {plan && (
        <>
          <header className="page-header">
            <div>
              <h1>
                {plan.student.fullName} · {plan.student.studentId}
              </h1>
              <p>Graduation plan · {plan.student.major}</p>
            </div>
          </header>
          {user?.role === 'coordinator' && plan.status === 'Submitted' && (
            <DecisionPanel plan={plan} onDecided={setPlan} />
          )}
          <PlanView plan={plan} testId="graduation-plan" />
        </>
      )}
    </div>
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
    <section className="gplan-decision" data-testid="graduation-plan-decision">
      <h3>Decision</h3>
      <label className="field-label" htmlFor="gplan-note">
        Response note
      </label>
      <textarea
        id="gplan-note"
        className="field-control gplan-note-input"
        rows={3}
        maxLength={1000}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        placeholder="Required: the reason for your decision, shown to the Advisor"
        data-testid="graduation-plan-note"
      />
      {error && (
        <p role="alert" className="notice notice-danger" data-testid="graduation-plan-decision-error">
          {error}
        </p>
      )}
      <div className="gplan-actions">
        <Button
          variant="danger"
          onClick={() => setConfirming('Rejected')}
          disabled={noteMissing || saving}
          testId="graduation-plan-reject"
        >
          Reject
        </Button>
        <Button onClick={() => setConfirming('Accepted')} disabled={noteMissing || saving} testId="graduation-plan-accept">
          Accept
        </Button>
      </div>
      <ConfirmDialog
        open={confirming === 'Accepted'}
        title="Accept graduation plan?"
        message="Accepting confirms that the student can complete the remaining graduation requirements as planned. The student will be able to see the plan."
        confirmLabel="Accept plan"
        loading={saving}
        onConfirm={decide}
        onCancel={() => setConfirming(null)}
        testId="graduation-plan-confirm-accept"
      />
      <ConfirmDialog
        open={confirming === 'Rejected'}
        title="Reject graduation plan?"
        message="The plan goes back to the student's Advisor to correct and submit again."
        confirmLabel="Reject plan"
        tone="danger"
        loading={saving}
        onConfirm={decide}
        onCancel={() => setConfirming(null)}
        testId="graduation-plan-confirm-reject"
      />
    </section>
  );
}
