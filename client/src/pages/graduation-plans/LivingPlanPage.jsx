// The full Living plan on a page of its own (extra feature), opened from the graduation plan page:
// the student's own (/my-graduation-plan/living-plan), or a student's for their Advisor or a
// Coordinator (/living-plans/:studentId). The accepted plan itself is never changed.
import { useParams } from 'react-router-dom';
import { useSession } from '../../session/SessionContext.jsx';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { EmptyState } from '../../components/ui';
import { LivingPlan } from './LivingPlan.jsx';
import { PlanSwitch } from './PlanSwitch.jsx';

export function LivingPlanPage() {
  const { user } = useSession();
  const { studentId } = useParams();
  const isStudent = user?.role === 'student';
  return (
    <>
      <PageHeader
        title="Living plan"
        subtitle={
          isStudent
            ? 'Your accepted graduation plan compared with what really happened, and your way back on track.'
            : `Student ${studentId}: the accepted graduation plan compared with what really happened.`
        }
        back={isStudent ? { to: '/my-graduation-plan', label: 'Graduation plan' } : { to: '/living-plans', label: 'Living plans' }}
        actions={<PlanSwitch current="living" studentId={studentId} testId="living-plan-switch" />}
      />
      <LivingPlan
        studentId={studentId}
        testId="living-plan"
        showHero={false}
        empty={
          <EmptyState icon="graduation" title="No accepted graduation plan">
            {isStudent
              ? 'Your Living plan appears once the Coordinator accepts your graduation plan.'
              : 'This student has no accepted graduation plan you can see.'}
          </EmptyState>
        }
      />
    </>
  );
}
