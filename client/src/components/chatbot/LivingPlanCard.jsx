// The Living plan under an assistant's answer, from the plan-recovery response the tool returned,
// sized for the chat panel. The path is told one subject at a time: a row of steps on top, then one
// card for where graduation lands, one card per affected course (keep our pick or tap another
// option), and the final path, the courses placed on a small timeline, with the save button. The
// link to the Living plan page is the message's page pill, after the last card (ChatMessage).
// Everything here is clicked, not typed:
//   - tapping an option previews the path at once (POST /plan-recovery/mine/preview);
//   - "Continue with this path" asks for a confirmation, then saves it and tells the advisor (PUT);
//   - the what-if tiles (the on-track card, "what if I fail X?") try courses of this term
//     (POST /plan-recovery/mine/what-if);
//   - the ✨ buttons send a question to the assistant.
// The numbers always come from the Living plan engine; the assistant only writes the words around.
// The state and the what-if panel are the Living plan page's own
// (pages/graduation-plans/livingPlanParts.jsx).
// card: { type: 'livingPlan', variant: 'current' | 'preview' | 'whatIf', recovery, baseline?, picked? }
import { useEffect, useRef, useState } from 'react';
import { Button, Icon, Notice } from '../ui';
import {
  GRADUATION_SEMESTER,
  SaveState,
  WhatIfPanel,
  askAboutIssue,
  graduationTermOf,
  plural,
  termLabel,
  useLivingPlan,
  useWhatIf,
} from '../../pages/graduation-plans/livingPlanParts.jsx';
import { useChatActions } from './ChatActionsContext.js';

function titleOf(recovery) {
  if (recovery.status === 'onTrack') return "You're right on track";
  if (recovery.projected.graduatesOnTime) return "You're still on track to graduate";
  const before = recovery.original.lastSemester;
  const after = recovery.projected.lastSemester;
  const later = after != null && before != null ? Math.max(after - before, 0) : 0;
  return later > 0 ? `You can still graduate, ${plural(later, 'semester')} later` : 'You can still graduate';
}

// The question "Explain these picks" sends
function explainPicks(recovery) {
  const picks = recovery.issues.filter((i) => i.selected).map((i) => `${i.courseCode} in ${i.selected.name}`);
  if (!picks.length) return 'What should I do about my graduation plan?';
  return recovery.issues.some((i) => i.chosen)
    ? `I'm looking at this path: ${picks.join(', ')}. Is it a good choice, and what changes compared with the recommended picks?`
    : `Why are these the best picks for me: ${picks.join(', ')}?`;
}

// "Summer Round 1 2026/2027" -> "Summer R1 26/27", for chips and the timeline (the full name is
// their tooltip)
export const shortTerm = (name) =>
  name ? name.replace('Summer Round ', 'Summer R').replace(/\b\d{2}(\d{2})\/\d{2}(\d{2})\b/, '$1/$2') : name;

// Where graduation lands on the path shown: the term, and on time or how late
function graduationOf(recovery) {
  const term = graduationTermOf(recovery.projected.terms) ?? '—';
  const semester = recovery.projected.lastSemester;
  if (recovery.projected.graduatesOnTime) return { term, semester, note: 'On time', good: true };
  const late = semester != null ? Math.max(semester - GRADUATION_SEMESTER, 1) : 1;
  return { term, semester, note: `${plural(late, 'semester')} later`, good: false };
}

// What an option costs, in a few words: on its chip, before it's tapped
function costOf(option) {
  const parts = [];
  if (option.graduatesOnTime) parts.push(option.recommended ? 'Our pick' : 'On time');
  else if (option.graduationSemester != null) parts.push(`+${Math.max(option.graduationSemester - GRADUATION_SEMESTER, 1)} sem`);
  if (option.extraHours) parts.push('extra hours');
  if (option.bachelorEligible === false) parts.push('bachelor waits');
  if (option.pushedCourses?.length) parts.push(`moves ${option.pushedCourses.join(', ')}`);
  return parts.join(' · ');
}

// The course's tag: what happened, in one or two words
const tagOf = (issue) =>
  issue.reason === 'failed'
    ? { text: issue.grade ? `Failed · ${issue.grade}` : 'Failed', tone: 'is-danger' }
    : issue.reason === 'notTaken'
      ? { text: 'Not taken', tone: 'is-soft' }
      : { text: `Waits for ${issue.because}`, tone: 'is-soft' };

// Why the course goes where it goes, in one line of plain words
function reasonOf(issue) {
  const best = issue.options.find((o) => o.recommended);
  const why = issue.recommendation?.replace(/^Recommended: /, '').replace(/^./, (c) => c.toUpperCase());
  const parts = [];
  if (best && why) parts.push(issue.selected?.recommended ? why : `Our pick would be ${best.name}: ${why.toLowerCase()}`);
  if (issue.neededBy?.length) {
    const codes = issue.neededBy.map((n) => n.courseCode).join(', ');
    parts.push(`${codes} ${issue.neededBy.length === 1 ? 'needs' : 'need'} it first`);
  }
  return parts.join(' · ');
}

function Eyebrow({ children }) {
  return (
    <p className="lp-eyebrow">
      <Icon name="graduation" size={14} /> {children}
    </p>
  );
}

// A ✨ button that asks Vota about what's on the card
function AskButton({ label, onClick, disabled, testId }) {
  return (
    <button type="button" className="chat-lp-ai" aria-label={label} title={label} onClick={onClick} disabled={disabled} data-testid={testId}>
      <Icon name="sparkle" size={16} />
    </button>
  );
}

// A card from an earlier visit shows what was true then; one click loads it again
function Stale({ onReload, busy }) {
  return (
    <p className="chat-lp-stale">
      <Icon name="clock" size={14} />
      From earlier in this chat
      <button type="button" className="lp-link" onClick={onReload} disabled={busy} data-testid="chat-lp-reload">
        Load it again
      </button>
    </p>
  );
}

// Graduation in one line: the term (struck-out old one first when it moved) and on time or how late.
// It flashes when a tapped option changes it.
function GradLine({ recovery, testId }) {
  const grad = graduationOf(recovery);
  const before = graduationTermOf(recovery.original.terms);
  const moved = before && before !== grad.term;
  const bachelor = recovery.projected.bachelor;
  const outcome = `${grad.term}|${grad.semester}|${grad.good}`;
  const last = useRef(outcome);
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (last.current === outcome) return undefined;
    last.current = outcome;
    setFlash(true);
    const timer = setTimeout(() => setFlash(false), 900);
    return () => clearTimeout(timer);
  }, [outcome]);
  return (
    <div className={`chat-lp-grad ${grad.good ? 'is-good' : 'is-late'}${flash ? ' is-flash' : ''}`} data-testid={`${testId}-graduation`}>
      <span className="chat-lp-grad-icon" aria-hidden="true">
        <Icon name="graduation" size={18} />
      </span>
      <span className="chat-lp-grad-text">
        <span className="chat-lp-grad-term">
          {moved && (
            <>
              <s className="lp-muted">{before}</s>
              <Icon name="chevron-right" size={14} />
            </>
          )}
          <strong>{grad.term}</strong>
        </span>
        <span className="lp-muted">
          {grad.semester != null ? `Semester ${grad.semester}` : 'Graduation'}
          {bachelor ? ` · Bachelor ${bachelor.term.name}${bachelor.eligible ? '' : ', a few courses first'}` : ''}
        </span>
      </span>
      <span className={`lp-tag ${grad.good ? 'is-good' : 'is-warm'}`}>{grad.note}</span>
    </div>
  );
}

// The row of steps on top of the flow: each dot goes back (or ahead) to its card
function Stepper({ labels, at, onGo, busy, testId }) {
  return (
    <ol className="chat-lp-stepper" aria-label="Steps">
      {labels.map((label, i) => (
        <li key={label}>
          <button
            type="button"
            className={`chat-lp-dot${i < at ? ' is-done' : ''}${i === at ? ' is-current' : ''}`}
            aria-current={i === at ? 'step' : undefined}
            onClick={() => onGo(i)}
            disabled={busy || i === at}
            data-testid={`${testId}-step`}
          >
            <span className="chat-lp-dot-mark" aria-hidden="true">
              {i < at ? <Icon name="check" size={10} /> : i + 1}
            </span>
            <span className="chat-lp-dot-label">{label}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

// One affected course: what happened, where it goes now and why, and the other options as chips
function CourseBody({ issue, editable, busy, onPick, testId }) {
  const selected = issue.selected;
  const tag = tagOf(issue);
  const reason = reasonOf(issue);
  const hints = [...new Set([...(issue.hints ?? []), ...(selected?.hints ?? [])])];
  return (
    <div className="chat-lp-course" data-testid={`${testId}-issue`}>
      <div className="chat-lp-course-top">
        <span className="chat-lp-code">{issue.courseCode}</span>
        <span className="chat-lp-course-name">{issue.courseName}</span>
        <span className={`lp-tag ${tag.tone}`}>{tag.text}</span>
      </div>
      <p className="chat-lp-move">
        <s className="lp-muted">{termLabel(issue.plannedTerm) ?? 'Not in the plan'}</s>
        <Icon name="chevron-right" size={16} />
        <strong key={selected?.name ?? 'none'}>{selected ? selected.name : 'No place found yet'}</strong>
      </p>
      {reason && (
        <p className="chat-lp-reason">
          <Icon name="check" size={14} />
          <span>{reason}</span>
        </p>
      )}
      {hints.map((hint) => (
        <p key={hint} className="chat-lp-hint">
          <Icon name="info" size={14} />
          <span>{hint}</span>
        </p>
      ))}
      {issue.options.length > 0 && (
        <div className="chat-lp-chips" role="radiogroup" aria-label={`Where to take ${issue.courseCode}`}>
          {issue.options.map((option) => {
            const on = selected?.name === option.name;
            return (
              <button
                key={option.name}
                type="button"
                role="radio"
                aria-checked={on}
                className={`chat-lp-chip${on ? ' is-on' : ''}${option.graduatesOnTime ? '' : ' is-late'}`}
                title={option.name}
                disabled={!editable || busy}
                onClick={() => !on && onPick(issue.courseCode, option)}
                data-testid={`${testId}-option`}
              >
                <span className="chat-lp-chip-term">
                  {on && <Icon name="check" size={12} />}
                  {shortTerm(option.name)}
                </span>
                <span className="chat-lp-chip-cost">{costOf(option)}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// The final path on a small timeline: the coming terms that hold a moved course, left to right, the
// last one marked with graduation. An affected course's pill opens its card again.
function PathTimeline({ recovery, editable, busy, onOpen, testId }) {
  const stepOf = new Map(recovery.issues.map((issue, i) => [issue.courseCode, i + 1]));
  const gradTerm = graduationTermOf(recovery.projected.terms);
  const moved = (course) => Boolean(course.change) || stepOf.has(course.courseCode);
  const terms = [...recovery.projected.terms]
    .filter((t) => t.phase !== 'ended')
    .sort((a, b) => a.order - b.order)
    .filter((t) => t.name === gradTerm || t.courses.some(moved));
  const unplaced = recovery.issues.filter((issue) => !issue.selected);
  const pill = (code) =>
    stepOf.has(code) && editable ? (
      <button
        key={code}
        type="button"
        className="chat-lp-pill is-issue"
        onClick={() => onOpen(stepOf.get(code))}
        disabled={busy}
        title={`Change where ${code} goes`}
        data-testid={`${testId}-revisit`}
      >
        {code}
      </button>
    ) : (
      <span key={code} className={`chat-lp-pill${stepOf.has(code) ? ' is-issue' : ''}`}>
        {code}
      </span>
    );
  return (
    <div className="chat-lp-timeline-wrap">
      <ol className="chat-lp-timeline" aria-label="Where your courses go" data-testid={`${testId}-timeline`}>
        {terms.map((term) => (
          <li key={term.name} className={`chat-lp-term${term.name === gradTerm ? ' is-grad' : ''}`}>
            <span className="chat-lp-term-name" title={term.name}>
              {shortTerm(term.name)}
            </span>
            <span className="chat-lp-pills">{term.courses.filter(moved).map((c) => pill(c.courseCode))}</span>
            {term.name === gradTerm && (
              <span className="chat-lp-term-grad">
                <Icon name="graduation" size={12} /> Graduation
              </span>
            )}
          </li>
        ))}
      </ol>
      {unplaced.length > 0 && (
        <p className="chat-lp-hint">
          <Icon name="info" size={14} />
          <span>
            Not placed yet: <span className="chat-lp-pills">{unplaced.map((issue) => pill(issue.courseCode))}</span>
          </span>
        </p>
      )}
    </div>
  );
}

export function LivingPlanCard({ card, fresh = false }) {
  if (!card?.recovery) return null;
  if (card.variant === 'whatIf') return <WhatIfCard card={card} />;
  return <PathCard card={card} fresh={fresh} />;
}

// The path, one subject at a time: step 0 where graduation lands, steps 1..n one card per affected
// course, then the final path with the save button. A card from an earlier visit, or a path the
// assistant previewed, opens on the final path; the steps on top lead back to each course.
function PathCard({ card, fresh }) {
  const testId = 'chat-lp';
  const { ask, busy: asking } = useChatActions();
  const plan = useLivingPlan(card.recovery, { unsaved: card.variant === 'preview' });
  const { recovery, busy, error, pick, save, undo, reload, dirty, isSaved } = plan;
  const [stale, setStale] = useState(!fresh);
  const [confirming, setConfirming] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const whatIf = useWhatIf(recovery);

  const issues = recovery.issues;
  const finalStep = issues.length + 1;
  const walk = fresh && card.variant !== 'preview' && issues.length > 0;
  const [step, setStep] = useState(walk ? 0 : finalStep);
  const currentRef = useRef(null);
  const moved = useRef(false);
  const at = Math.min(step, finalStep);

  // The new card comes into view; not on the first render (the widget already scrolls to the answer)
  useEffect(() => {
    if (moved.current) currentRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [at]);

  const go = (next) => {
    moved.current = true;
    setConfirming(false);
    setStep(next);
  };
  const refresh = async () => {
    await reload();
    setStale(false);
  };

  if (recovery.status === 'onTrack') {
    const term = graduationTermOf(recovery.original.terms);
    return (
      <section className="chat-card chat-lp lp" aria-label="Living plan" data-testid={testId}>
        <div className="lp-ontrack">
          <span className="lp-ontrack-icon" aria-hidden="true">
            <Icon name="check" size={20} />
          </span>
          <div className="lp-ontrack-body">
            <p className="lp-ontrack-title">You&apos;re right on track</p>
            <p className="lp-muted">Everything so far went as planned{term ? `: graduation stays in ${term}` : ''}.</p>
          </div>
        </div>
        {whatIf.candidates.length > 0 && (
          <div className="chat-lp-section">
            <p className="chat-lp-label">
              <Icon name="shield" size={16} /> What if a course doesn&apos;t go well?
            </p>
            <WhatIfPanel recovery={recovery} whatIf={whatIf} testId={testId} />
          </div>
        )}
      </section>
    );
  }

  const editable = recovery.canChoose;
  const issue = at > 0 && at < finalStep ? issues[at - 1] : null;
  const labels = ['Graduation', ...issues.map((i) => i.courseCode), 'Your path'];
  const saved = isSaved && !dirty;
  const headline =
    card.variant === 'preview' && !saved
      ? 'A path to try'
      : saved
        ? recovery.acknowledgedAt
          ? 'Your Advisor has seen this path'
          : 'Saved · your Advisor was told'
        : 'Your path is ready';

  return (
    <div className="chat-lp-flow" data-testid={testId}>
      {issues.length > 0 && <Stepper labels={labels} at={at} onGo={go} busy={busy} testId={testId} />}

      {at === 0 && (
        <section ref={currentRef} className="chat-card chat-lp lp" aria-label="Living plan: your graduation" data-testid={`${testId}-overview`}>
          <header className="chat-lp-head">
            <Eyebrow>Living plan</Eyebrow>
            <h3 className="chat-lp-title">{titleOf(recovery)}</h3>
            {stale && <Stale onReload={refresh} busy={busy} />}
          </header>
          <GradLine recovery={recovery} testId={testId} />
          <p className="chat-lp-intro">
            {plural(issues.length, 'course')} {issues.length === 1 ? 'needs' : 'need'} a new place.{' '}
            {issues.length === 1 ? "Let's look at it." : "Let's look at them one at a time."}
          </p>
          <div className="chat-lp-actions">
            <Button variant="primary" onClick={() => go(1)} data-testid={`${testId}-start`}>
              {issues.length === 1 ? `Show me ${issues[0].courseCode}` : "Let's go"}
            </Button>
            <button type="button" className="lp-link" onClick={() => go(finalStep)} data-testid={`${testId}-skip`}>
              Skip to my path
            </button>
          </div>
        </section>
      )}

      {issue && (
        <section
          ref={currentRef}
          className="chat-card chat-lp lp"
          aria-label={`Course ${at} of ${issues.length}: ${issue.courseCode}`}
          data-testid={`${testId}-course-step`}
        >
          <header className="chat-lp-head is-row">
            <Eyebrow>
              Course {at} of {issues.length}
            </Eyebrow>
            {ask && (
              <AskButton
                label={`Ask Vota why ${issue.courseCode} goes there`}
                onClick={() => ask(askAboutIssue(issue))}
                disabled={asking}
                testId={`${testId}-ask`}
              />
            )}
          </header>
          <CourseBody issue={issue} editable={editable} busy={busy} onPick={pick} testId={testId} />
          <GradLine recovery={recovery} testId={testId} />
          {error && <Notice tone="danger">{error}</Notice>}
          <div className="chat-lp-actions">
            <Button variant="primary" icon="check" onClick={() => go(at + 1)} disabled={busy} data-testid={`${testId}-next`}>
              {at < issues.length ? 'Looks good, next' : 'Looks good, see my path'}
            </Button>
            <Button variant="plain" onClick={() => go(at - 1)} disabled={busy} data-testid={`${testId}-back`}>
              Back
            </Button>
          </div>
        </section>
      )}

      {at === finalStep && (
        <section ref={currentRef} className="chat-card chat-lp lp" aria-label="Living plan: your path" data-testid={`${testId}-final`}>
          <header className="chat-lp-head is-row">
            <div className="chat-lp-head-text">
              <Eyebrow>Living plan</Eyebrow>
              <h3 className={`chat-lp-title${saved ? ' is-saved' : ''}${justSaved ? ' is-pop' : ''}`} data-testid={`${testId}-headline`}>
                {saved && (
                  <span className="chat-lp-saved-mark" aria-hidden="true">
                    <Icon name="check" size={14} />
                  </span>
                )}
                {headline}
              </h3>
            </div>
            {ask && (
              <AskButton
                label="Explain these picks"
                onClick={() => ask(explainPicks(recovery))}
                disabled={asking}
                testId={`${testId}-explain`}
              />
            )}
          </header>
          {stale && <Stale onReload={refresh} busy={busy} />}

          <GradLine recovery={recovery} testId={testId} />
          <PathTimeline recovery={recovery} editable={editable} busy={busy} onOpen={go} testId={testId} />

          {recovery.projected.warnings.length > 0 && (
            <div className="chat-lp-warnings" data-testid={`${testId}-warnings`}>
              <p className="chat-lp-label">Worth mentioning to your Advisor</p>
              {recovery.projected.warnings.map((w) => (
                <p key={w} className="chat-lp-hint">
                  <Icon name="info" size={14} />
                  <span>{w}</span>
                </p>
              ))}
            </div>
          )}

          {error && <Notice tone="danger">{error}</Notice>}


          <div className="chat-lp-foot">
            <SaveState recovery={recovery} isStudent dirty={dirty} testId={testId} />
            {confirming ? (
              <div className="chat-lp-confirm" role="group" aria-label="Save this path" data-testid={`${testId}-confirm`}>
                <p>Save this path and tell your Advisor? Your accepted plan stays as it is.</p>
                <div className="chat-lp-actions">
                  <Button
                    variant="primary"
                    icon="check"
                    loading={busy}
                    disabled={busy}
                    onClick={async () => {
                      await save();
                      setConfirming(false);
                      setStale(false);
                      setJustSaved(true);
                    }}
                    data-testid={`${testId}-confirm-save`}
                  >
                    Yes, save it
                  </Button>
                  <Button variant="plain" onClick={() => setConfirming(false)} disabled={busy}>
                    Not yet
                  </Button>
                </div>
              </div>
            ) : (
              editable &&
              dirty && (
                <Button
                  variant="primary"
                  icon="check"
                  className="chat-lp-main"
                  onClick={() => setConfirming(true)}
                  disabled={busy}
                  data-testid={`${testId}-save`}
                >
                  {recovery.savedAt ? 'Save my changes' : 'Continue with this path'}
                </Button>
              )
            )}
            {editable && saved && !recovery.acknowledgedAt && (
              <button type="button" className="lp-link chat-lp-undo" onClick={undo} disabled={busy} data-testid={`${testId}-undo`}>
                <Icon name="replay" size={14} />
                Undo my choice
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

// "What if I fail X?" asked in the chat: the answer for those courses, and the tiles to try others
function WhatIfCard({ card }) {
  const testId = 'chat-lp';
  const baseline = card.baseline ?? card.recovery;
  const whatIf = useWhatIf(baseline, { picked: card.picked ?? card.recovery.whatIf ?? [], answer: card.recovery });
  return (
    <section className="chat-card chat-lp lp" aria-label="What if a course doesn't go well" data-testid={`${testId}-what-if-card`}>
      <header className="chat-lp-head">
        <Eyebrow>Living plan · just a preview</Eyebrow>
        <h3 className="chat-lp-title">What if it doesn&apos;t go well?</h3>
        <p className="lp-muted">Nothing is saved, and nobody is told. Tick other courses to try them.</p>
      </header>
      <WhatIfPanel recovery={baseline} whatIf={whatIf} testId={testId} />
    </section>
  );
}
