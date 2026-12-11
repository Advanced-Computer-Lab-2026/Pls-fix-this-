// The Living plan under an assistant's answer, drawn with the Living plan page's own parts
// (pages/graduation-plans/livingPlanParts.jsx) from the plan-recovery response the tool returned:
// the graduation term before and after, each affected course with its options, "what if a course
// doesn't go well?", and the path term by term. Everything here is clicked, not typed:
//   - picking an option previews the path at once (POST /plan-recovery/mine/preview);
//   - "Continue with this path" asks for a confirmation, then saves it and tells the advisor (PUT);
//   - the what-if tiles try courses of this term (POST /plan-recovery/mine/what-if);
//   - "Ask why", a clicked course and "Explain these picks" send a question to the assistant.
// The numbers always come from the Living plan engine; the assistant only writes the words around.
// card: { type: 'livingPlan', variant: 'current' | 'preview' | 'whatIf', recovery, baseline?, picked? }
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Icon, Notice } from '../ui';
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
} from '../../pages/graduation-plans/livingPlanParts.jsx';
import { useChatActions } from './ChatActionsContext.js';

export const LIVING_PLAN_PATH = '/my-graduation-plan/living-plan';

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

function Eyebrow({ children }) {
  return (
    <p className="lp-eyebrow">
      <Icon name="graduation" size={14} /> {children}
    </p>
  );
}

function OpenLink({ onNavigate }) {
  return (
    <Link to={LIVING_PLAN_PATH} className="lp-link chat-lp-open" onClick={onNavigate} data-testid="chat-lp-open">
      Open the Living plan
      <Icon name="chevron-right" size={16} />
    </Link>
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

export function LivingPlanCard({ card, fresh = false, onNavigate }) {
  if (!card?.recovery) return null;
  if (card.variant === 'whatIf') return <WhatIfCard card={card} onNavigate={onNavigate} />;
  return <PathCard card={card} fresh={fresh} onNavigate={onNavigate} />;
}

function PathCard({ card, fresh, onNavigate }) {
  const testId = 'chat-lp';
  const { ask, busy: asking } = useChatActions();
  const plan = useLivingPlan(card.recovery, { unsaved: card.variant === 'preview' });
  const { recovery, busy, error, pick, save, undo, reload, dirty, isSaved } = plan;
  const [stale, setStale] = useState(!fresh);
  const [openCode, setOpenCode] = useState(null);
  const [panel, setPanel] = useState(null); // 'whatIf' | 'path' | null
  const [confirming, setConfirming] = useState(false);
  const whatIf = useWhatIf(recovery);

  const refresh = async () => {
    await reload();
    setStale(false);
  };
  const toggle = (name) => setPanel((current) => (current === name ? null : name));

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
        <div className="chat-lp-foot">
          <OpenLink onNavigate={onNavigate} />
        </div>
      </section>
    );
  }

  const editable = recovery.canChoose;
  const sendAsk = ask && !asking ? ask : null;

  return (
    <section className="chat-card chat-lp lp" aria-label="Living plan" data-testid={testId}>
      <header className="chat-lp-head">
        <Eyebrow>{card.variant === 'preview' ? 'Living plan · a path to try' : 'Living plan'}</Eyebrow>
        <h3 className="chat-lp-title">{titleOf(recovery)}</h3>
        {stale && <Stale onReload={refresh} busy={busy} />}
      </header>

      <GraduationCard recovery={recovery} testId={testId} />
      <Steps recovery={recovery} saved={isSaved} isStudent />

      {error && <Notice tone="danger">{error}</Notice>}

      <div className="chat-lp-section">
        <p className="chat-lp-label">{plural(recovery.issues.length, 'course')} to place again</p>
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
              onAsk={ask}
              askDisabled={asking}
            />
          ))}
        </div>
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

      <div className="chat-lp-tabs" role="group" aria-label="More about this path">
        <button
          type="button"
          className={`chat-lp-tab${panel === 'path' ? ' is-on' : ''}`}
          aria-expanded={panel === 'path'}
          onClick={() => toggle('path')}
          data-testid={`${testId}-path-toggle`}
        >
          <Icon name="offerings" size={16} />
          Term by term
        </button>
        {whatIf.candidates.length > 0 && (
          <button
            type="button"
            className={`chat-lp-tab${panel === 'whatIf' ? ' is-on' : ''}`}
            aria-expanded={panel === 'whatIf'}
            onClick={() => toggle('whatIf')}
            data-testid={`${testId}-what-if-toggle`}
          >
            <Icon name="shield" size={16} />
            What if a course doesn&apos;t go well?
          </button>
        )}
      </div>
      {panel === 'path' && <SideBySide recovery={recovery} testId={testId} compact onAsk={ask} askDisabled={asking} />}
      {panel === 'whatIf' && <WhatIfPanel recovery={recovery} whatIf={whatIf} testId={testId} />}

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
          <div className="chat-lp-actions">
            {editable && (
              <Button
                variant="primary"
                icon="check"
                onClick={() => setConfirming(true)}
                disabled={busy || !dirty}
                data-testid={`${testId}-save`}
              >
                {recovery.savedAt ? 'Save my changes' : 'Continue with this path'}
              </Button>
            )}
            {editable && isSaved && !recovery.acknowledgedAt && (
              <Button variant="plain" icon="replay" onClick={undo} disabled={busy} data-testid={`${testId}-undo`}>
                Undo my choice
              </Button>
            )}
            {ask && (
              <button
                type="button"
                className="lp-link lp-ask"
                disabled={!sendAsk}
                onClick={() => sendAsk?.(explainPicks(recovery))}
                data-testid={`${testId}-explain`}
              >
                <Icon name="sparkle" size={16} />
                Explain these picks
              </button>
            )}
          </div>
        )}
        <OpenLink onNavigate={onNavigate} />
      </div>
    </section>
  );
}

// "What if I fail X?" asked in the chat: the answer for those courses, and the tiles to try others
function WhatIfCard({ card, onNavigate }) {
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
      <div className="chat-lp-foot">
        <OpenLink onNavigate={onNavigate} />
      </div>
    </section>
  );
}
