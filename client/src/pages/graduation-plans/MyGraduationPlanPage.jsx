// Req 114: the advising student's own graduation plan, visible only once the Coordinator accepted it
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { EmptyState, Notice, Skeleton } from '../../components/ui';
import { PlanView } from './GraduationPlanTab.jsx';
import { PlanSwitch } from './PlanSwitch.jsx';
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
    <>
      <PageHeader
        title="Graduation plan"
        subtitle="The courses you will take in each term until you graduate, as accepted by the Coordinator."
        actions={plan && <PlanSwitch current="accepted" testId="my-graduation-plan-switch" />}
      />
      {error && <Notice tone="danger">{error}</Notice>}
      {!error && plan === undefined && <Skeleton width="100%" height="20rem" radius="var(--radius-lg)" />}
      {plan === null && (
        <EmptyState icon="history" title="No accepted graduation plan yet">
          Your Advisor prepares it, and it appears here once the Coordinator accepts it.
        </EmptyState>
      )}
      {plan && <PlanView plan={plan} testId="my-graduation-plan" />}
    </>
  );
}
