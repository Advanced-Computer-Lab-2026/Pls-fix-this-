// The Living plan: an accepted graduation plan compared with what really happened. The accepted
// plan never changes. When a planned course was failed, not taken, or blocked by one of those, the
// student sees, in calm and plain words, where each one can go instead (next semester, a Summer
// round, with the bachelor, or an extra semester), with the best one already picked, and their new
// path next to the accepted plan. They can also try "what if I fail a course this term?" without
// saving anything. Their Advisor sees the chosen path read-only and can mark it as seen.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useSession } from '../../session/SessionContext.jsx';
import { Button, Dialog, Icon, Notice, Skeleton } from '../../components/ui';
import {
  CourseCard,
  GraduationCard,
  SaveState,
  SideBySide,
  Steps,
  WhatIfPanel,
  graduationTermOf,
  plural,
  useLivingPlan,
  useWhatIf,
} from './livingPlanParts.jsx';
import './livingPlan.css';

// Where the full Living plan opens: the student's own page, or the staff page for a student
export const livingPlanPath = (isStudent, studentId) => (isStudent ? '/my-graduation-plan/living-plan' : `/living-plans/${studentId}`);

// On the graduation plan page: the Living plan's top (how it is going, the steps and graduation),
// with an arrow to the full Living plan on its own page
export function LivingPlanLink({ studentId, testId = 'living-plan-link' }) {
  const { user } = useSession();
  const isStudent = user?.role === 'student';
  const [recovery, setRecovery] = useState(undefined);

  useEffect(() => {
    let cancelled = false;
    const path = isStudent ? '/plan-recovery/mine' : `/plan-recovery/students/${studentId}`;
    api
      .get(path)
      .then((data) => !cancelled && setRecovery(data.recovery ?? null))
      .catch(() => !cancelled && setRecovery(null));
    return () => {
      cancelled = true;
    };
  }, [isStudent, studentId]);

  if (recovery === undefined) return <Skeleton width="100%" height="10rem" radius="var(--radius-lg)" />;
  if (!recovery) return null;

  const to = livingPlanPath(isStudent, studentId);
  if (recovery.status === 'onTrack') {
    const term = graduationTermOf(recovery.original.terms);
    return (
      <section className="lp lp-preview" data-testid={testId} aria-label="Living plan">
        <div className="lp-ontrack">
          <span className="lp-ontrack-icon" aria-hidden="true">
            <Icon name="check" size={20} />
          </span>
          <div className="lp-ontrack-body">
            <p className="lp-ontrack-title">{isStudent ? "You're right on track" : 'On track'}</p>
            <p className="lp-muted">Everything so far went as planned{term ? `: graduation stays in ${term}` : ''}.</p>
          </div>
          {isStudent && (
            <Link to={to} className="lp-go is-quiet" data-testid={`${testId}-open`}>
              What if a course doesn&apos;t go well?
              <Icon name="chevron-right" size={18} />
            </Link>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="lp lp-preview" data-testid={testId} aria-label="Living plan">
      <Hero
        recovery={recovery}
        isStudent={isStudent}
        saved={Boolean(recovery.savedAt)}
        testId={testId}
        action={
          <Link to={to} className="lp-go" data-testid={`${testId}-open`}>
            {isStudent ? (recovery.savedAt ? 'See your path' : 'See your path and choose') : "See the student's path"}
            <Icon name="chevron-right" size={18} />
          </Link>
        }
      />
    </section>
  );
}

// mode follows the viewer: a student works on their own path, staff only look at it
// empty: what to show when there is no accepted plan this viewer may see
// showHero: false on the Living plan page, whose top is on the graduation plan page
export function LivingPlan({ studentId, testId = 'living-plan', empty = null, showHero = true }) {
  const { user } = useSession();
  const isStudent = user?.role === 'student';
  // recovery: undefined while loading, null when there is nothing to show
  const { recovery, remember, busy, error, pick, save, undo, acknowledge, dirty, isSaved: saved } = useLivingPlan(undefined, { studentId });
  const [openCode, setOpenCode] = useState(null); // the course whose options are open
  const [showFull, setShowFull] = useState(!showHero); // the plans side by side (open on its own page)

  useEffect(() => {
    let cancelled = false;
    const path = isStudent ? '/plan-recovery/mine' : `/plan-recovery/students/${studentId}`;
    api
      .get(path)
      .then((data) => !cancelled && remember(data.recovery ?? null))
      .catch(() => !cancelled && remember(null)); // no accepted plan this viewer may see
    return () => {
      cancelled = true;
    };
  }, [isStudent, studentId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (recovery === undefined) return <Skeleton width="100%" height="10rem" radius="var(--radius-lg)" />;
  if (!recovery) return empty;

  if (recovery.status === 'onTrack') {
    const term = graduationTermOf(recovery.original.terms);
    return (
      <section className="lp" data-testid={`${testId}-on-track`} aria-label="Living plan">
        <div className="lp-ontrack">
          <span className="lp-ontrack-icon" aria-hidden="true">
            <Icon name="check" size={20} />
          </span>
          <div className="lp-ontrack-body">
            <p className="lp-ontrack-title">{isStudent ? "You're right on track" : 'On track'}</p>
            <p className="lp-muted">Everything so far went as planned{term ? `: graduation stays in ${term}` : ''}.</p>
          </div>
          {isStudent && <WhatIf recovery={recovery} testId={testId} />}
        </div>
      </section>
    );
  }

  const editable = isStudent && recovery.canChoose;

  return (
    <section className="lp" data-testid={testId} aria-label="Living plan">
      {showHero && <Hero recovery={recovery} isStudent={isStudent} saved={saved} testId={testId} />}

      {error && <Notice tone="danger">{error}</Notice>}

      <div className="lp-section-head lp-section-row">
        <div>
          <h3>{isStudent ? 'Your courses, one by one' : 'Affected courses'}</h3>
          <p className="lp-muted">
            {editable
              ? "Our pick is already chosen for each course. Open the options only if you'd like something else."
              : 'The picks the student made, or our recommendation where they made none.'}
          </p>
        </div>
        {isStudent && <WhatIf recovery={recovery} testId={testId} />}
      </div>

      <div className="lp-cards">
        {recovery.issues.map((issue) => (
          <CourseCard
            key={issue.courseCode}
            issue={issue}
            open={openCode === issue.courseCode}
            onToggle={() => setOpenCode(openCode === issue.courseCode ? null : issue.courseCode)}
            editable={editable}
            busy={busy}
            onPick={pick}
            testId={testId}
          />
        ))}
      </div>

      {recovery.projected.warnings.length > 0 && (
        <Notice tone="info" title="Worth a quick word with your Advisor">
          <ul className="lp-warnings">
            {recovery.projected.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Notice>
      )}

      <div className="lp-foot">
        <button
          type="button"
          className="lp-link"
          aria-expanded={showFull}
          onClick={() => setShowFull(!showFull)}
          data-testid={`${testId}-full-toggle`}
        >
          <Icon name="offerings" size={16} />
          {showFull ? 'Hide the side-by-side view' : 'Compare with the accepted plan, side by side'}
          <Icon name={showFull ? 'chevron-up' : 'chevron-down'} size={16} />
        </button>
        <div className="lp-foot-actions">
          <SaveState recovery={recovery} isStudent={isStudent} dirty={dirty} testId={testId} />
          {editable && saved && !recovery.acknowledgedAt && (
            <Button variant="plain" icon="replay" onClick={undo} disabled={busy} data-testid={`${testId}-undo`}>
              Undo my choice
            </Button>
          )}
          {editable && (
            <Button
              variant="primary"
              icon="check"
              onClick={save}
              loading={busy}
              disabled={busy || !dirty}
              data-testid={`${testId}-save`}
            >
              {recovery.savedAt ? 'Save my changes' : 'Continue with this path'}
            </Button>
          )}
          {recovery.canAcknowledge && (
            <Button
              variant="primary"
              icon="check"
              onClick={acknowledge}
              loading={busy}
              disabled={busy}
              data-testid={`${testId}-acknowledge`}
            >
              Mark as seen
            </Button>
          )}
        </div>
      </div>

      {showFull && <SideBySide recovery={recovery} testId={testId} />}
    </section>
  );
}

// ---------- The top: reassurance, the graduation card and the steps ----------

function Hero({ recovery, isStudent, saved, testId, action = null }) {
  const before = recovery.original.lastSemester;
  const after = recovery.projected.lastSemester;
  const onTime = recovery.projected.graduatesOnTime;
  const later = after != null && before != null ? Math.max(after - before, 0) : 0;
  const n = recovery.issues.length;
  const name = recovery.student.fullName.split(' ')[0];

  let title;
  if (isStudent) {
    if (onTime) title = "You're still on track to graduate";
    else title = later > 0 ? `You can still graduate, ${plural(later, 'semester')} later` : 'You can still graduate';
  } else {
    title = onTime ? `${name} is still on track to graduate` : `${name} graduates ${plural(later, 'semester')} later on this path`;
  }

  return (
    <header className="lp-hero" data-testid={`${testId}-summary`}>
      <div className="lp-hero-text">
        <p className="lp-eyebrow">
          <Icon name="graduation" size={14} /> Living plan
        </p>
        <h2>{title}</h2>
        <p className="lp-sub">
          {isStudent
            ? `${plural(n, 'course')} didn't go as planned. That happens, and it's fixable. Your accepted plan stays safe, and there is a path that gets you there. We already picked the best option for each course, so you only need to look it over.`
            : `${plural(n, 'course')} went off the accepted plan. The plan itself is unchanged; this is the path the student is on.`}
        </p>
        <Steps recovery={recovery} saved={saved} isStudent={isStudent} />
        {action && <div className="lp-hero-action">{action}</div>}
      </div>
      <GraduationCard recovery={recovery} testId={testId} />
    </header>
  );
}

// ---------- What if I fail a course this term? ----------
// The student ticks up to 3 courses of the running term; the answer updates as they tick (nothing
// is saved, nobody is told). Only the newest answer is shown, so a slow reply never overwrites it.

// The page opens "what if" in a side dialog; the assistant's card shows the same panel inline
function WhatIf({ recovery, testId }) {
  const whatIf = useWhatIf(recovery);
  const [open, setOpen] = useState(false);
  if (!whatIf.candidates.length) return null;
  return (
    <>
      <button
        type="button"
        className="lp-whatif-trigger"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        data-testid={`${testId}-what-if`}
      >
        <Icon name="shield" size={16} />
        What if a course doesn&apos;t go well?
      </button>
      <Dialog
        open={open}
        side="right"
        title="What if it doesn't go well?"
        description="Just a preview: nothing is saved, and nobody is told."
        cancelLabel="Close"
        onClose={() => setOpen(false)}
      >
        <WhatIfPanel recovery={recovery} whatIf={whatIf} testId={testId} />
      </Dialog>
    </>
  );
}
