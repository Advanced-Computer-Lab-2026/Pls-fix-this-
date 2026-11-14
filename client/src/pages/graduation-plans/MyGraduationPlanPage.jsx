// Req 114: the advising student's own graduation plan, visible only once the Coordinator accepted it
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { Spinner } from '../../components/ui';
import { PlanView } from './GraduationPlanTab.jsx';
import './graduationPlans.css';

export function MyGraduationPlanPage() {
  const [plan, setPlan] = useState(undefined); // undefined while loading, null when none accepted
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .get('/graduation-plans/mine')
      .then((data) => !cancelled && setPlan(data.graduationPlan ?? null))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="page" data-testid="my-graduation-plan-page">
      <header className="page-header">
        <div>
          <h1>Graduation plan</h1>
          <p>The courses you will take in each term until you graduate, as accepted by the Coordinator.</p>
        </div>
      </header>
      {error && (
        <p role="alert" className="notice notice-danger" data-testid="my-graduation-plan-error">
          {error}
        </p>
      )}
      {!error && plan === undefined && <Spinner label="Loading your graduation plan" />}
      {plan === null && (
        <p className="notice" data-testid="my-graduation-plan-none">
          You do not have an accepted graduation plan yet. Your Advisor prepares it, and it appears here once the
          Coordinator accepts it.
        </p>
      )}
      {plan && <PlanView plan={plan} testId="my-graduation-plan" />}
    </div>
  );
}
