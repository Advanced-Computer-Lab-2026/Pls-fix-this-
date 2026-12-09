// The Living plan: an accepted graduation plan compared with what really happened. The accepted
// plan never changes. When a planned course was failed, not taken, or blocked by one of those, the
// student sees, in calm and plain words, where each one can go instead (next semester, a Summer
// round, with the bachelor, or an extra semester), with the best one already picked, and their new
// path next to the accepted plan. They can also try "what if I fail a course this term?" without
// saving anything. Their Advisor sees the chosen path read-only and can mark it as seen.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useSession } from '../../session/SessionContext.jsx';
import { Button, Dialog, Icon, Notice, Skeleton, useToast } from '../../components/ui';
import './livingPlan.css';

const KIND_LABEL = {
  nextSemester: 'Next semester',
  summer: 'Summer round',
  withBachelor: 'With the bachelor',
  extraSemester: 'Extra semester',
};
const KIND_ICON = { nextSemester: 'terms', summer: 'clock', withBachelor: 'graduation', extraSemester: 'plus' };

const OUTCOME = {
  passed: { label: 'Passed', tone: 'good', icon: 'check' },
  inProgress: { label: 'In progress', tone: 'info', icon: 'clock' },
  failed: { label: 'Failed', tone: 'soft', icon: null },
  notTaken: { label: 'Not taken', tone: 'soft', icon: null },
  blocked: { label: 'Waiting', tone: 'soft', icon: null },
  planned: { label: 'Planned', tone: 'neutral', icon: null },
  doneEarly: { label: 'Done early', tone: 'good', icon: 'check' },
};
const CHANGE = {
  retake: { label: 'Retake', tone: 'accent' },
  moved: { label: 'Moved here', tone: 'accent' },
  pushed: { label: 'Moved later', tone: 'warm' },
  swapped: { label: 'Swapped elective', tone: 'accent' },
};
// Students graduate after semester 10 (graduation_plans.rules GRADUATION_SEMESTER)
const GRADUATION_SEMESTER = 10;

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const termLabel = (t) => (t ? `${t.season} ${t.academicYear}` : null);

// The last term of a timeline that has courses: where graduation happens
const graduationTermOf = (terms) =>
  [...terms].filter((t) => t.courses.length).sort((a, b) => a.order - b.order).at(-1)?.name ?? null;

const selectionKey = (recovery) =>
  JSON.stringify((recovery?.issues ?? []).map((i) => [i.courseCode, i.selected?.name ?? null]));

const choicesOf = (recovery) =>
  recovery.issues
    .filter((i) => i.selected)
    .map((i) => ({ courseCode: i.courseCode, academicYear: i.selected.academicYear, season: i.selected.season }));

// What happened to the course, in one plain sentence
function storyOf(issue) {
  const where = termLabel(issue.plannedTerm);
  if (issue.reason === 'failed') {
    return where
      ? `It didn't work out in ${where}${issue.grade ? ` (${issue.grade})` : ''}.`
      : `It didn't work out${issue.grade ? ` (${issue.grade})` : ''}, and it isn't in your plan yet.`;
  }
  if (issue.reason === 'notTaken') return `It wasn't taken in ${where}, as the plan expected.`;
  return `It's planned for ${where}, but it needs ${issue.because} first.`;
}

const tagOf = (issue) =>
  issue.reason === 'failed'
    ? `Retake${issue.grade ? ` · ${issue.grade}` : ''}`
    : issue.reason === 'notTaken'
      ? 'Not taken yet'
      : `Waits for ${issue.because}`;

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
  const toast = useToast();
  const [recovery, setRecovery] = useState(undefined); // undefined: loading, null: nothing to show
  const [savedChoices, setSavedChoices] = useState(null); // the saved path's picks (null: none saved)
  const [savedKey, setSavedKey] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [openCode, setOpenCode] = useState(null); // the course whose options are open
  const [showFull, setShowFull] = useState(!showHero); // the plans side by side (open on its own page)

  const remember = (next) => {
    setRecovery(next);
    setSavedKey(next?.savedAt ? selectionKey(next) : null);
    setSavedChoices(next?.savedAt ? choicesOf(next) : null);
  };

  useEffect(() => {
    let cancelled = false;
    const path = isStudent ? '/plan-recovery/mine' : `/plan-recovery/students/${studentId}`;
    api
      .get(path)
      .then((data) => !cancelled && remember(data.recovery ?? null))
      .catch(() => !cancelled && setRecovery(null)); // no accepted plan this viewer may see
    return () => {
      cancelled = true;
    };
  }, [isStudent, studentId]);

  // The student's current picks (the ones they clicked, not the recommended defaults)
  const picksWith = (courseCode, option) => [
    ...recovery.issues
      .filter((i) => i.chosen && i.courseCode !== courseCode)
      .map((i) => ({ courseCode: i.courseCode, academicYear: i.selected.academicYear, season: i.selected.season })),
    ...(option ? [{ courseCode, academicYear: option.academicYear, season: option.season }] : []),
  ];

  async function act(work) {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const pick = (courseCode, option) =>
    act(async () => {
      const data = await api.post('/plan-recovery/mine/preview', { choices: picksWith(courseCode, option) });
      setRecovery(data.recovery);
      if (data.recovery.droppedChoices?.length) {
        toast.info(`${data.recovery.droppedChoices.join(', ')} went back to our pick: your earlier choice no longer fits.`);
      }
    });

  // Saves these picks as the path, or with null removes the saved path (our picks are shown again)
  const store = async (choices) => {
    const data = choices ? await api.put('/plan-recovery/mine', { choices }) : await api.del('/plan-recovery/mine');
    remember(data.recovery);
  };

  const save = () =>
    act(async () => {
      const before = savedChoices;
      await store(choicesOf(recovery));
      toast.success('Your path is saved, and your Advisor has been told.', {
        action: { label: 'Undo', onClick: () => act(() => store(before)) },
      });
    });

  const undo = () =>
    act(async () => {
      await store(null);
      toast.info('Your saved path was undone. Our picks are shown again.');
    });

  const acknowledge = () =>
    act(async () => {
      const data = await api.post(`/plan-recovery/students/${studentId}/acknowledge`);
      remember(data.recovery);
      toast.success('The student has been told you saw their path.');
    });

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
  const dirty = selectionKey(recovery) !== savedKey;
  const saved = Boolean(recovery.savedAt) && !dirty;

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

function Steps({ recovery, saved, isStudent }) {
  const steps = [
    { label: isStudent ? 'Look over our picks' : 'Options worked out', done: true },
    { label: isStudent ? 'Continue with your path' : 'Student chose a path', done: isStudent ? saved : Boolean(recovery.savedAt) },
    { label: 'Advisor has seen it', done: Boolean(recovery.acknowledgedAt) },
  ];
  const current = steps.findIndex((s) => !s.done);
  return (
    <ol className="lp-steps" aria-label="Progress">
      {steps.map((step, i) => (
        <li
          key={step.label}
          className={step.done ? 'is-done' : i === current ? 'is-current' : ''}
          aria-current={i === current ? 'step' : undefined}
        >
          <span className="lp-step-dot" aria-hidden="true">
            {step.done ? <Icon name="check" size={12} /> : i + 1}
          </span>
          {step.label}
        </li>
      ))}
    </ol>
  );
}

// Graduation before -> after. The new side replays its entrance whenever it changes.
function GraduationCard({ recovery, testId }) {
  const before = recovery.original.lastSemester;
  const after = recovery.projected.lastSemester;
  const onTime = recovery.projected.graduatesOnTime;
  const beforeTerm = graduationTermOf(recovery.original.terms);
  const afterTerm = graduationTermOf(recovery.projected.terms);
  const same = before === after && beforeTerm === afterTerm;
  const bachelor = recovery.projected.bachelor;
  const late = after != null ? Math.max(after - GRADUATION_SEMESTER, 1) : 1;
  return (
    <div className={`lp-grad ${onTime ? 'is-good' : 'is-late'}`} data-testid={`${testId}-graduation`}>
      <span className="lp-grad-caption">Graduation</span>
      <div className="lp-grad-row">
        <div className="lp-grad-side is-old">
          <span className="lp-grad-label">Accepted plan</span>
          <span className="lp-grad-term">{beforeTerm ?? '—'}</span>
          <span className="lp-muted">Semester {before ?? '—'}</span>
        </div>
        <span className="lp-grad-arrow" aria-hidden="true">
          <Icon name="chevron-right" size={20} />
        </span>
        <div className="lp-grad-side is-new" key={`${afterTerm}-${after}`}>
          <span className="lp-grad-label">Your path</span>
          <span className="lp-grad-term">{afterTerm ?? '—'}</span>
          <span className="lp-muted">Semester {after ?? '—'}</span>
        </div>
      </div>
      <span className={`lp-grad-pill ${onTime ? 'is-good' : 'is-late'}`} key={`pill-${onTime}-${same}-${after}`}>
        <Icon name={onTime ? 'check' : 'clock'} size={14} />
        {onTime ? (same ? 'Same graduation term' : 'Still on time') : `${plural(late, 'semester')} later`}
      </span>
      {bachelor && (
        <span className="lp-grad-foot">
          Bachelor: {bachelor.term.name}
          {bachelor.eligible ? '' : ' · a few courses come first'}
        </span>
      )}
    </div>
  );
}

function SaveState({ recovery, isStudent, dirty, testId }) {
  let text;
  let good = false;
  if (isStudent) {
    if (recovery.acknowledgedAt && !dirty) {
      text = 'Your Advisor has seen this path';
      good = true;
    } else if (recovery.savedAt && !dirty) text = `Saved ${new Date(recovery.savedAt).toLocaleDateString()}. Your Advisor has been told.`;
    else if (recovery.savedAt) text = 'You changed some picks: save them to update your path.';
    else text = 'Nothing saved yet: our picks are shown.';
  } else if (recovery.acknowledgedAt) {
    text = `You saw this path on ${new Date(recovery.acknowledgedAt).toLocaleDateString()}`;
    good = true;
  } else if (recovery.savedAt) text = `Chosen by the student on ${new Date(recovery.savedAt).toLocaleDateString()}`;
  else text = "The student hasn't chosen yet: our picks are shown";
  return (
    <span className={`lp-save-state${good ? ' is-good' : ''}`} data-testid={`${testId}-save-state`}>
      {good && <Icon name="check" size={14} />}
      {text}
    </span>
  );
}

// ---------- One affected course ----------

// The bachelor option counts as extra hours (an Advisor approves them); the others need nothing extra
const EXTRA_HOURS = 'Needs extra hours';

// What else an option changes, in a few words
function consequence(option) {
  const parts = [];
  if (option.pushedCourses.length) parts.push(`Moves ${option.pushedCourses.join(', ')} later`);
  if (option.swappedElectives?.length) parts.push(`Swaps ${option.swappedElectives.map((s) => `${s.from} for ${s.to}`).join(', ')}`);
  if (!option.bachelorEligible) parts.push('The bachelor has to wait');
  return parts.length ? parts.join(' · ') : null;
}

function CourseCard({ issue, open, onToggle, editable, busy, onPick, testId }) {
  const planned = termLabel(issue.plannedTerm);
  const best = issue.options.find((o) => o.recommended);
  const selected = issue.selected;
  const optionsId = `${testId}-options-${issue.courseCode.replace(/\s+/g, '-')}`;
  const reason = issue.recommendation?.replace(/^Recommended: /, '').replace(/^./, (c) => c.toUpperCase());
  const hints = [...new Set([...(issue.hints ?? []), ...(selected?.hints ?? [])])];
  return (
    <article className={`lp-card${open ? ' is-open' : ''}`} data-testid={`${testId}-issue`}>
      {/* Left: the course and what happened. Right: where it goes now, and why. */}
      <div className="lp-card-main">
        <div className="lp-card-head">
          <div className="lp-card-title">
            <span className="lp-card-code">{issue.courseCode}</span>
            <span className="lp-card-name">{issue.courseName}</span>
          </div>
          <span className="lp-tag is-soft">{tagOf(issue)}</span>
        </div>

        <p className="lp-story">{storyOf(issue)}</p>
        {issue.neededBy?.length > 0 && (
          <p className="lp-why">
            <Icon name="info" size={14} />
            <span>
              <strong>Why it matters:</strong> {issue.neededBy.map((n) => `${n.courseCode} (${n.term})`).join(', ')}{' '}
              {issue.neededBy.length === 1 ? 'needs' : 'need'} it first.
            </span>
          </p>
        )}

        {issue.options.length > 0 && (
          <button
            type="button"
            className="lp-link lp-options-toggle"
            onClick={onToggle}
            aria-expanded={open}
            aria-controls={optionsId}
            data-testid={`${testId}-change`}
          >
            {open ? 'Hide the options' : `${editable ? 'Choose something else' : 'See all options'} (${issue.options.length})`}
            <Icon name={open ? 'chevron-up' : 'chevron-down'} size={16} />
          </button>
        )}
      </div>

      <div className="lp-card-side">
        <div className="lp-move">
          <div className="lp-move-box is-was">
            <span className="lp-move-label">Planned</span>
            <span className="lp-move-term">{planned ?? 'Not in the plan'}</span>
          </div>
          <span className="lp-move-arrow" aria-hidden="true">
            <Icon name="chevron-right" size={18} />
          </span>
          <div className="lp-move-box is-now" key={selected?.name ?? 'none'}>
            <span className="lp-move-label">{selected?.recommended ? 'Our pick' : selected ? 'Your pick' : 'Now'}</span>
            <span className="lp-move-term">{selected ? selected.name : 'No place found yet'}</span>
            {selected && (
              <span className="lp-muted">
                {KIND_LABEL[selected.kind]}
                {selected.extraHours ? ` · ${EXTRA_HOURS}` : ''}
              </span>
            )}
          </div>
        </div>

        {/* Why this place, then anything worth knowing: one box, one row each */}
        {((best && reason) || hints.length > 0) && (
          <ul className="lp-notes">
            {best && reason && (
              <li className="lp-note is-good">
                <Icon name="check" size={14} />
                <span>
                  {selected?.recommended ? <strong>Why this one: </strong> : <strong>Our pick would be {best.name}. </strong>}
                  {reason}
                </span>
              </li>
            )}
            {hints.map((hint) => (
              <li key={hint} className="lp-note is-info">
                <Icon name="info" size={14} />
                <span>{hint}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {open && (
        <div id={optionsId} className="lp-card-options">
          <ChoiceGrid
            issue={issue}
            editable={editable}
            busy={busy}
            onPick={onPick}
            testId={testId}
          />
        </div>
      )}
    </article>
  );
}

// When graduation would be with this option, in a few words
function whenText(option) {
  if (option.graduationSemester == null) return null;
  if (option.graduatesOnTime) return 'On time';
  const late = Math.max(option.graduationSemester - GRADUATION_SEMESTER, 1);
  return `${plural(late, 'semester')} later`;
}

// Each option in three short lines: what kind it is, the term, and when graduation would be
function ChoiceGrid({ issue, editable, busy, onPick, testId }) {
  return (
    <div className="lp-choices" role="radiogroup" aria-label={`Where to take ${issue.courseCode}`}>
      {issue.options.map((option) => {
        const selected = issue.selected?.name === option.name;
        return (
          <button
            key={option.kind}
            type="button"
            role="radio"
            aria-checked={selected}
            className={`lp-choice${selected ? ' is-selected' : ''}`}
            disabled={!editable || busy}
            onClick={() => !selected && onPick(issue.courseCode, option)}
            data-testid={`${testId}-option`}
          >
            <span className="lp-choice-top">
              <span className="lp-choice-kind">
                <Icon name={KIND_ICON[option.kind]} size={16} />
                {KIND_LABEL[option.kind]}
              </span>
              {option.recommended && <span className="lp-badge">Our pick</span>}
            </span>
            <span className="lp-choice-term">{option.name}</span>
            <span className="lp-choice-meta">
              {whenText(option) && (
                <span className={option.graduatesOnTime ? 'is-good' : 'is-late'}>{whenText(option)}</span>
              )}
              {option.extraHours && <span className="is-late">{EXTRA_HOURS}</span>}
            </span>
            {[consequence(option), ...option.hints].filter(Boolean).map((note) => (
              <span key={note} className="lp-choice-note">
                {note}
              </span>
            ))}
          </button>
        );
      })}
    </div>
  );
}

// ---------- What if I fail a course this term? ----------
// The student ticks up to 3 courses of the running term; the answer updates as they tick (nothing
// is saved, nobody is told). Only the newest answer is shown, so a slow reply never overwrites it.

function WhatIf({ recovery, testId }) {
  const candidates = useMemo(() => {
    const running = recovery.original.terms.find((t) => t.phase === 'running');
    return (running?.courses ?? []).filter((c) => c.outcome === 'planned' || c.outcome === 'inProgress');
  }, [recovery]);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState([]);
  const [answer, setAnswer] = useState({ for: '', recovery: null });
  const [error, setError] = useState('');
  const key = picked.join('|');

  useEffect(() => {
    if (!picked.length) return undefined;
    let current = true;
    setError('');
    const timer = setTimeout(() => {
      api
        .post('/plan-recovery/mine/what-if', { courseCodes: picked })
        .then((data) => current && setAnswer({ for: key, recovery: data.recovery }))
        .catch((err) => current && setError(err.message));
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!candidates.length) return null;

  const toggle = (code) =>
    setPicked((list) => (list.includes(code) ? list.filter((c) => c !== code) : list.length < 3 ? [...list, code] : list));
  const loading = picked.length > 0 && answer.for !== key && !error;
  const full = picked.length >= 3;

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
        <div className="lp-wi">
          <section className="lp-wi-section" aria-label="Courses this term">
            <div className="lp-wi-label">
              <span>Courses this term</span>
              <span className={`lp-wi-count${full ? ' is-full' : ''}`}>{picked.length}/3 picked</span>
            </div>
            <div className="lp-wi-tiles">
              {candidates.map((c) => {
                const on = picked.includes(c.courseCode);
                return (
                  <button
                    key={c.courseCode}
                    type="button"
                    aria-pressed={on}
                    className={`lp-wi-tile${on ? ' is-on' : ''}`}
                    disabled={!on && full}
                    onClick={() => toggle(c.courseCode)}
                    data-testid={`${testId}-what-if-course`}
                  >
                    <span className="lp-wi-tile-text">
                      <strong>{c.courseCode}</strong>
                      <span className="lp-muted">{c.courseName}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="lp-wi-section" aria-live="polite" aria-label="What would happen">
            <div className="lp-wi-label">
              <span>What would happen</span>
            </div>
            {error && <Notice tone="danger">{error}</Notice>}
            {!picked.length && (
              <div className="lp-wi-empty">
                <Icon name="shield" size={22} />
                <span>Pick a course above to see your way back.</span>
              </div>
            )}
            {picked.length > 0 && answer.recovery && (
              <WhatIfResult result={answer.recovery} baseline={recovery} picked={picked} stale={loading} testId={testId} />
            )}
            {loading && !answer.recovery && <Skeleton width="100%" height="8rem" radius="1.25rem" />}
          </section>
        </div>
      </Dialog>
    </>
  );
}

function WhatIfResult({ result, baseline, picked, stale, testId }) {
  const after = result.projected.lastSemester;
  const before = baseline.projected.lastSemester;
  const onTime = result.projected.graduatesOnTime;
  const term = graduationTermOf(result.projected.terms);
  const tried = result.issues.filter((i) => i.whatIf && picked.includes(i.courseCode));
  const knockOn = [...new Set(tried.flatMap((i) => i.selected?.pushedCourses ?? []))];
  const bachelorWaits = result.projected.bachelor && !result.projected.bachelor.eligible;
  const later = after != null && before != null ? Math.max(after - before, 0) : 0;
  const nowTerm = baseline.original.terms.find((t) => t.phase === 'running')?.name;
  return (
    <div className={`lp-wi-result ${onTime ? 'is-good' : 'is-late'}${stale ? ' is-stale' : ''}`} data-testid={`${testId}-what-if-result`}>
      <div className="lp-wi-verdict">
        <span className="lp-wi-verdict-icon" aria-hidden="true">
          <Icon name={onTime ? 'check' : 'clock'} size={18} />
        </span>
        <span className="lp-wi-verdict-text">
          <strong>{onTime ? "You'd still graduate on time" : `You'd graduate ${plural(later || 1, 'semester')} later`}</strong>
          <span className="lp-muted">
            {term} · semester {after}
            {later === 0 ? ' · same as now' : ''}
          </span>
        </span>
      </div>

      <ol className="lp-wi-courses">
        {tried.map((issue) => {
          const others = issue.options.filter((o) => o.name !== issue.selected?.name);
          const sel = issue.selected;
          return (
            <li key={issue.courseCode} className="lp-wi-card">
              <div className="lp-wi-card-head">
                <span className="lp-wi-name">
                  <strong>{issue.courseCode}</strong>
                  <span className="lp-muted">{issue.courseName}</span>
                </span>
                {sel?.extraHours && <span className="lp-wi-badge">{EXTRA_HOURS}</span>}
              </div>
              {sel ? (
                <div className="lp-move lp-wi-move">
                  <div className="lp-move-box is-was">
                    <span className="lp-move-label">This term</span>
                    <span className="lp-move-term">{nowTerm ?? '—'}</span>
                  </div>
                  <span className="lp-move-arrow" aria-hidden="true">
                    <Icon name="chevron-right" size={18} />
                  </span>
                  <div className="lp-move-box is-now">
                    <span className="lp-move-label">Retake · {KIND_LABEL[sel.kind].toLowerCase()}</span>
                    <span className="lp-move-term">{sel.name}</span>
                  </div>
                </div>
              ) : (
                <span className="lp-muted">No retake place found: your Advisor can help.</span>
              )}
              {others.length > 0 && (
                <div className="lp-wi-also">
                  <span className="lp-muted">Also possible</span>
                  {others.map((o) => (
                    <span key={o.name} className="lp-wi-also-chip" title={KIND_LABEL[o.kind]}>
                      {o.name}
                    </span>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {knockOn.length > 0 && (
        <p className="lp-wi-note">
          {knockOn.join(', ')} would move later, since {knockOn.length === 1 ? 'it needs' : 'they need'} these first.
        </p>
      )}
      {bachelorWaits && <p className="lp-wi-note">Your bachelor semester would wait until these are done.</p>}
    </div>
  );
}

// ---------- The accepted plan and the new path, side by side ----------

// Every course linked to this one through prerequisites (what it needs and what needs it), itself included
function relatedTo(code, prerequisites) {
  const needs = (c) => prerequisites[c] ?? [];
  const neededBy = (c) => Object.keys(prerequisites).filter((other) => prerequisites[other].includes(c));
  const seen = new Set([code]);
  for (const step of [needs, neededBy]) {
    const queue = [code];
    while (queue.length) {
      for (const next of step(queue.shift())) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
  }
  return seen;
}

function SideBySide({ recovery, testId }) {
  const [showDone, setShowDone] = useState(false);
  const [focus, setFocus] = useState(null);
  const [opened, setOpened] = useState(null); // term names open; null: the changed terms

  const rows = useMemo(() => {
    const byName = new Map();
    const add = (term, side) => {
      const row = byName.get(term.name) ?? { name: term.name, order: term.order, semester: term.semester, phase: term.phase };
      row[side] = term;
      if (row.semester == null) row.semester = term.semester;
      byName.set(term.name, row);
    };
    recovery.original.terms.forEach((t) => add(t, 'before'));
    recovery.projected.terms.forEach((t) => add(t, 'after'));
    const codes = (term) => (term?.courses ?? []).map((c) => c.courseCode).sort().join();
    return [...byName.values()]
      .map((row) => ({
        ...row,
        changed: row.phase !== 'ended' && (codes(row.before) !== codes(row.after) || (row.after?.courses ?? []).some((c) => c.change)),
      }))
      .sort((a, b) => a.order - b.order);
  }, [recovery]);

  const related = focus ? relatedTo(focus, recovery.prerequisites ?? {}) : null;
  const done = rows.filter((r) => r.phase === 'ended');
  const visible = rows.filter((r) => showDone || r.phase !== 'ended');
  const open = opened ?? new Set(rows.filter((r) => r.changed).map((r) => r.name));
  const toggle = (name) => {
    const next = new Set(open);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    setOpened(next);
  };
  const allOpen = visible.every((r) => open.has(r.name));

  return (
    <div className="lp-sbs" data-testid={`${testId}-timeline`}>
      <div className="lp-sbs-tools">
        <button
          type="button"
          className="lp-link"
          onClick={() => setOpened(allOpen ? new Set() : new Set(visible.map((r) => r.name)))}
          data-testid={`${testId}-toggle-all`}
        >
          <Icon name={allOpen ? 'chevron-up' : 'chevron-down'} size={16} />
          {allOpen ? 'Close all terms' : 'Open all terms'}
        </button>
        {done.length > 0 && (
          <button type="button" className="lp-link" aria-pressed={showDone} onClick={() => setShowDone(!showDone)}>
            {showDone ? 'Hide finished terms' : `Show ${plural(done.length, 'finished term')}`}
          </button>
        )}
        <span className="lp-legend">
          <span className="lp-tag is-accent">Retake / moved here</span>
          <span className="lp-tag is-warm">Moved later</span>
          <span className="lp-muted">Point at a course to see what it&apos;s linked to</span>
        </span>
      </div>

      <div className={`lp-sbs-grid${related ? ' has-focus' : ''}`}>
        <div className="lp-sbs-row lp-sbs-head" aria-hidden="true">
          <span />
          <span>Accepted plan</span>
          <span>Your path</span>
        </div>
        {visible.map((row) => {
          const isOpen = open.has(row.name);
          const count = (row.after ?? row.before)?.courses.length ?? 0;
          return (
            <div key={row.name} className={`lp-sbs-row is-${row.phase}${row.changed ? ' is-changed' : ''}${isOpen ? ' is-open' : ' is-closed'}`}>
              <button
                type="button"
                className="lp-when"
                aria-expanded={isOpen}
                onClick={() => toggle(row.name)}
                data-testid={`${testId}-term`}
              >
                <span className="lp-when-name">
                  <Icon name={isOpen ? 'chevron-down' : 'chevron-right'} size={16} />
                  {row.name}
                </span>
                <span className="lp-muted">
                  {row.semester != null ? `Semester ${row.semester}` : ''}
                  {row.phase === 'running' ? ' · now' : row.phase === 'ended' ? ' · done' : ''}
                </span>
                <span className="lp-when-tags">
                  {row.changed && <span className="lp-tag is-accent">Changes</span>}
                  {row.after?.isBachelor && <span className="lp-tag is-accent">Bachelor</span>}
                  {row.after?.added && <span className="lp-tag is-warm">Added term</span>}
                </span>
              </button>
              {isOpen ? (
                <>
                  <TermCell term={row.before} side="before" related={related} onFocus={setFocus} />
                  <TermCell term={row.after} side="after" related={related} onFocus={setFocus} />
                </>
              ) : (
                <button type="button" className="lp-sbs-closed" onClick={() => toggle(row.name)}>
                  {plural(count, 'course')}
                  {row.changed ? ' · something changes here' : row.phase === 'ended' ? ' · as it happened' : ' · same as the accepted plan'}
                </button>
              )}
            </div>
          );
        })}
        {!visible.length && <p className="lp-muted lp-sbs-empty">No term changes.</p>}
        <div className="lp-sbs-row lp-sbs-grad">
          <div className="lp-when">
            <span className="lp-when-name">
              <Icon name="graduation" size={16} /> Graduation
            </span>
          </div>
          <div className="lp-sbs-gradcell">
            {graduationTermOf(recovery.original.terms)} · semester {recovery.original.lastSemester}
          </div>
          <div className={`lp-sbs-gradcell ${recovery.projected.graduatesOnTime ? 'is-good' : 'is-late'}`}>
            {graduationTermOf(recovery.projected.terms)} · semester {recovery.projected.lastSemester}
            {recovery.projected.graduatesOnTime ? ' · on time' : ''}
          </div>
        </div>
      </div>
    </div>
  );
}

function TermCell({ term, side, related, onFocus }) {
  if (!term || !term.courses.length) return <div className="lp-cell is-empty">—</div>;
  const hours = term.courses.reduce((sum, c) => sum + (c.creditHours ?? 0), 0);
  return (
    <div className={`lp-cell is-${side}`}>
      <ul>
        {term.courses.map((course) => {
          const outcome = side === 'before' || term.phase === 'ended' ? OUTCOME[course.outcome] : null;
          const change = side === 'after' ? CHANGE[course.change] : null;
          const classes = [
            'lp-course',
            change && `is-${change.tone} lp-enter`,
            outcome?.tone === 'soft' && 'is-off',
            related && (related.has(course.courseCode) ? 'is-lit' : 'is-dim'),
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <li
              key={`${course.courseCode}-${course.change ?? ''}`}
              className={classes}
              tabIndex={0}
              onMouseEnter={() => onFocus(course.courseCode)}
              onMouseLeave={() => onFocus(null)}
              onFocus={() => onFocus(course.courseCode)}
              onBlur={() => onFocus(null)}
            >
              <span className="lp-code">{course.courseCode}</span>
              <span className="lp-name">{course.courseName}</span>
              {outcome && outcome.tone !== 'neutral' && (
                <span className={`lp-tag is-${outcome.tone}`}>
                  {outcome.icon && <Icon name={outcome.icon} size={12} />} {outcome.label}
                </span>
              )}
              {change && (
                <span className={`lp-tag is-${change.tone}`} title={course.from ? `Was in ${course.from}` : undefined}>
                  {change.label}
                  {course.from ? ` · from ${course.from}` : ''}
                  {course.replaces ? ` · instead of ${course.replaces}` : ''}
                  {course.because ? (course.because === 'BACH 800' ? ' · bachelor semester full' : ` · needs ${course.because}`) : ''}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <span className="lp-cell-hours">
        {hours} credit hours{term.maxHours != null && side === 'after' ? ` of ${term.maxHours}` : ''}
      </span>
    </div>
  );
}
