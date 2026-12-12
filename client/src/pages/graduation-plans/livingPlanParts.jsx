// The Living plan's parts, shared by the Living plan page (LivingPlan.jsx) and the assistant's
// Living plan card (components/chatbot/LivingPlanCard.jsx): the graduation card, the steps, one
// affected course with its options, "what if a course doesn't go well?", the plans side by side, and
// the state behind them (useLivingPlan, useWhatIf). They take the plan-recovery response as it comes
// from /api/plan-recovery, so both places show exactly what the engine worked out.
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api.js';
import { Icon, Notice, Skeleton, useToast } from '../../components/ui';
import './livingPlan.css';

export const KIND_LABEL = {
  nextSemester: 'Next semester',
  summer: 'Summer round',
  withBachelor: 'With the bachelor',
  extraSemester: 'Extra semester',
};
export const KIND_ICON = { nextSemester: 'terms', summer: 'clock', withBachelor: 'graduation', extraSemester: 'plus' };

export const OUTCOME = {
  passed: { label: 'Passed', tone: 'good', icon: 'check' },
  inProgress: { label: 'In progress', tone: 'info', icon: 'clock' },
  failed: { label: 'Failed', tone: 'soft', icon: null },
  notTaken: { label: 'Not taken', tone: 'soft', icon: null },
  blocked: { label: 'Waiting', tone: 'soft', icon: null },
  planned: { label: 'Planned', tone: 'neutral', icon: null },
  doneEarly: { label: 'Done early', tone: 'good', icon: 'check' },
};
export const CHANGE = {
  retake: { label: 'Retake', tone: 'accent' },
  moved: { label: 'Moved here', tone: 'accent' },
  pushed: { label: 'Moved later', tone: 'warm' },
  swapped: { label: 'Swapped elective', tone: 'accent' },
};
// Students graduate after semester 10 (graduation_plans.rules GRADUATION_SEMESTER)
export const GRADUATION_SEMESTER = 10;

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const termLabel = (t) => (t ? `${t.season} ${t.academicYear}` : null);

// The last term of a timeline that has courses: where graduation happens
export const graduationTermOf = (terms) =>
  [...terms].filter((t) => t.courses.length).sort((a, b) => a.order - b.order).at(-1)?.name ?? null;

export const selectionKey = (recovery) =>
  JSON.stringify((recovery?.issues ?? []).map((i) => [i.courseCode, i.selected?.name ?? null]));

export const choicesOf = (recovery) =>
  recovery.issues
    .filter((i) => i.selected)
    .map((i) => ({ courseCode: i.courseCode, academicYear: i.selected.academicYear, season: i.selected.season }));

// What happened to the course, in one plain sentence
export function storyOf(issue) {
  const where = termLabel(issue.plannedTerm);
  if (issue.reason === 'failed') {
    return where
      ? `It didn't work out in ${where}${issue.grade ? ` (${issue.grade})` : ''}.`
      : `It didn't work out${issue.grade ? ` (${issue.grade})` : ''}, and it isn't in your plan yet.`;
  }
  if (issue.reason === 'notTaken') return `It wasn't taken in ${where}, as the plan expected.`;
  return `It's planned for ${where}, but it needs ${issue.because} first.`;
}

export const tagOf = (issue) =>
  issue.reason === 'failed'
    ? `Retake${issue.grade ? ` · ${issue.grade}` : ''}`
    : issue.reason === 'notTaken'
      ? 'Not taken yet'
      : `Waits for ${issue.because}`;

export function Steps({ recovery, saved, isStudent }) {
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
export function GraduationCard({ recovery, testId }) {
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

export function SaveState({ recovery, isStudent, dirty, testId }) {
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

// ---------- The state: picks tried, saved, undone ----------

// What is saved: the picks of a saved path (their key, to tell when the student changed something)
const savedOf = (recovery, unsaved) =>
  recovery?.savedAt && !unsaved ? { key: selectionKey(recovery), choices: choicesOf(recovery) } : { key: null, choices: null };

// The Living plan for one viewer. initial: a plan-recovery response, or undefined while the page
// loads (then remember() it). unsaved: the picks shown are a preview, not the saved path (the
// assistant's preview card). studentId: for staff (acknowledge)
export function useLivingPlan(initial, { unsaved = false, studentId } = {}) {
  const toast = useToast();
  const [recovery, setRecovery] = useState(initial);
  const [saved, setSaved] = useState(() => savedOf(initial, unsaved));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const remember = (next) => {
    setRecovery(next);
    setSaved(savedOf(next));
  };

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
      const before = saved.choices;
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

  // Loads the plan again (the assistant's card from an earlier visit)
  const reload = () =>
    act(async () => {
      const data = await api.get('/plan-recovery/mine');
      if (data.recovery) remember(data.recovery);
    });

  const dirty = recovery ? selectionKey(recovery) !== saved.key : false;
  return { recovery, remember, busy, error, pick, save, undo, acknowledge, reload, dirty, isSaved: Boolean(recovery?.savedAt) && !dirty };
}

// ---------- One affected course ----------

// The bachelor option counts as extra hours (an Advisor approves them); the others need nothing extra
export const EXTRA_HOURS = 'Needs extra hours';

// What else an option changes, in a few words
export function consequence(option) {
  const parts = [];
  if (option.pushedCourses.length) parts.push(`Moves ${option.pushedCourses.join(', ')} later`);
  if (option.swappedElectives?.length) parts.push(`Swaps ${option.swappedElectives.map((s) => `${s.from} for ${s.to}`).join(', ')}`);
  if (!option.bachelorEligible) parts.push('The bachelor has to wait');
  return parts.length ? parts.join(' · ') : null;
}

// The question the assistant gets when the student asks about one course
export const askAboutIssue = (issue) =>
  issue.selected
    ? `Why is ${issue.courseCode} placed in ${issue.selected.name}? Compare it with my other options.`
    : `Where can I take ${issue.courseCode} now?`;

// onAsk(question), in the assistant's card: an "Ask why" link that sends a question about this course
export function CourseCard({ issue, open, onToggle, editable, busy, onPick, testId, onAsk = null, askDisabled = false }) {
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
        {onAsk && (
          <button
            type="button"
            className="lp-link lp-ask"
            onClick={() => onAsk(askAboutIssue(issue))}
            disabled={askDisabled}
            data-testid={`${testId}-ask`}
          >
            <Icon name="sparkle" size={16} />
            Ask why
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
export function whenText(option) {
  if (option.graduationSemester == null) return null;
  if (option.graduatesOnTime) return 'On time';
  const late = Math.max(option.graduationSemester - GRADUATION_SEMESTER, 1);
  return `${plural(late, 'semester')} later`;
}

// Each option in three short lines: what kind it is, the term, and when graduation would be
export function ChoiceGrid({ issue, editable, busy, onPick, testId }) {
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

// The running term's courses that can still go wrong
export const whatIfCandidates = (recovery) => {
  const running = recovery.original.terms.find((t) => t.phase === 'running');
  return (running?.courses ?? []).filter((c) => c.outcome === 'planned' || c.outcome === 'inProgress');
};

// initial: { picked, answer } when the answer is already known (the assistant asked it)
export function useWhatIf(recovery, initial = {}) {
  const candidates = useMemo(() => whatIfCandidates(recovery), [recovery]);
  const [picked, setPicked] = useState(initial.picked ?? []);
  const [answer, setAnswer] = useState({ for: (initial.picked ?? []).join('|'), recovery: initial.answer ?? null });
  const [error, setError] = useState('');
  const key = picked.join('|');

  useEffect(() => {
    if (!picked.length || answer.for === key) return undefined;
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

  const toggle = (code) =>
    setPicked((list) => (list.includes(code) ? list.filter((c) => c !== code) : list.length < 3 ? [...list, code] : list));
  const loading = picked.length > 0 && answer.for !== key && !error;
  return { candidates, picked, toggle, answer, error, loading, full: picked.length >= 3 };
}

// The course tiles and what would happen (in the page's side dialog, or inline in the assistant's card)
export function WhatIfPanel({ recovery, whatIf, testId }) {
  const { candidates, picked, toggle, answer, error, loading, full } = whatIf;
  return (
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
  );
}

export function WhatIfResult({ result, baseline, picked, stale, testId }) {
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
export function relatedTo(code, prerequisites) {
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

// The term a course sits in on the new path
const termOfCourse = (recovery, code) => recovery.projected.terms.find((t) => t.courses.some((c) => c.courseCode === code))?.name;

// compact: one column at a time (the assistant's narrow card), switched between "Your path" and
// "Accepted plan". onAsk(question): a course can be clicked to keep its links lit and ask about it
export function SideBySide({ recovery, testId, compact = false, onAsk = null, askDisabled = false }) {
  const [showDone, setShowDone] = useState(false);
  const [focus, setFocus] = useState(null);
  const [pinned, setPinned] = useState(null); // a clicked course (onAsk only)
  const [shown, setShown] = useState('after'); // compact: which column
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

  const lit = focus ?? pinned;
  const related = lit ? relatedTo(lit, recovery.prerequisites ?? {}) : null;
  const pin = onAsk ? (code) => setPinned((current) => (current === code ? null : code)) : null;
  const sides = compact ? [shown] : ['before', 'after'];
  const SIDE_LABEL = { before: 'Accepted plan', after: 'Your path' };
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
          <span className="lp-muted">{pin ? "Tap a course to light up what it's linked to and ask about it" : "Point at a course to see what it's linked to"}</span>
        </span>
      </div>

      {compact && (
        <div className="lp-sbs-switch" role="radiogroup" aria-label="Which plan to show">
          {['after', 'before'].map((side) => (
            <button
              key={side}
              type="button"
              role="radio"
              aria-checked={shown === side}
              className={shown === side ? 'is-on' : ''}
              onClick={() => setShown(side)}
              data-testid={`${testId}-show-${side}`}
            >
              {SIDE_LABEL[side]}
            </button>
          ))}
        </div>
      )}

      {pin && pinned && (
        <div className="lp-sbs-pinned" data-testid={`${testId}-pinned`}>
          <span>
            <strong>{pinned}</strong>
            <span className="lp-muted"> and the courses linked to it are lit</span>
          </span>
          <button
            type="button"
            className="lp-link lp-ask"
            disabled={askDisabled}
            onClick={() =>
              onAsk(
                `Tell me about ${pinned} in my path: why is it in ${termOfCourse(recovery, pinned) ?? 'that term'}, and which courses depend on it?`
              )
            }
            data-testid={`${testId}-ask-course`}
          >
            <Icon name="sparkle" size={16} />
            Ask about {pinned}
          </button>
        </div>
      )}

      <div className={`lp-sbs-grid${related ? ' has-focus' : ''}${compact ? ' is-compact' : ''}`}>
        <div className="lp-sbs-row lp-sbs-head" aria-hidden="true">
          <span />
          {sides.map((side) => (
            <span key={side}>{SIDE_LABEL[side]}</span>
          ))}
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
                  {sides.map((side) => (
                    <TermCell key={side} term={row[side]} side={side} related={related} onFocus={setFocus} onPick={pin} pinned={pinned} />
                  ))}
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
          {sides.includes('before') && (
            <div className="lp-sbs-gradcell">
              {graduationTermOf(recovery.original.terms)} · semester {recovery.original.lastSemester}
            </div>
          )}
          {sides.includes('after') && (
            <div className={`lp-sbs-gradcell ${recovery.projected.graduatesOnTime ? 'is-good' : 'is-late'}`}>
              {graduationTermOf(recovery.projected.terms)} · semester {recovery.projected.lastSemester}
              {recovery.projected.graduatesOnTime ? ' · on time' : ''}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// onPick(code): clicking a course pins it (the assistant's card)
export function TermCell({ term, side, related, onFocus, onPick = null, pinned = null }) {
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
            onPick && 'is-pickable',
            pinned === course.courseCode && 'is-pinned',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <li
              key={`${course.courseCode}-${course.change ?? ''}`}
              className={classes}
              tabIndex={0}
              onClick={onPick ? () => onPick(course.courseCode) : undefined}
              onKeyDown={onPick ? (event) => event.key === 'Enter' && onPick(course.courseCode) : undefined}
              aria-pressed={onPick ? pinned === course.courseCode : undefined}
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