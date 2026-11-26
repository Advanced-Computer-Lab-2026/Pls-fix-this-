// Req 95: an extra-hours request's history as a vertical timeline, grouped into what happened:
// Request -> Decision -> Payment -> Reversal. Steps that belong together are folded into one:
//   - card payments that failed one after another: "2 card payments failed" (opens to show each)
//   - "Cancelled" and the refund / removed deferral saved at the same moment: one step
//   entries: [{ status, label, at, by: { fullName, role } | null, note }], oldest first
import { useState } from 'react';
import { formatDateTime } from '../../lib/format.js';
import { Icon } from '../../components/ui';
import './timeline.css';

const ROLES = { advisor: 'Advisor', coordinator: 'Coordinator', administrator: 'Administrator', student: 'Student' };

const PHASES = [
  { id: 'request', title: 'Request', statuses: ['Pending', 'Withdrawn'] },
  { id: 'decision', title: 'Decision', statuses: ['Approved', 'Rejected'] },
  { id: 'payment', title: 'Payment', statuses: ['awaiting_payment_choice', 'paid', 'deferred', 'failed'] },
  { id: 'reversal', title: 'Reversal', statuses: ['Cancelled', 'refunded', 'deferred_cancelled'] },
];
const phaseOf = (status) => PHASES.find((p) => p.statuses.includes(status))?.id ?? 'request';

// The dot's colour for each status
const TONES = {
  Pending: 'warning', awaiting_payment_choice: 'warning', deferred: 'warning',
  Approved: 'success', paid: 'success',
  Rejected: 'danger', failed: 'danger',
};
const toneOf = (status) => TONES[status] ?? 'neutral';

const sameMoment = (a, b) => Math.abs(new Date(a.at) - new Date(b.at)) < 60_000;

// The entries as timeline steps: { phase, status, title, at, until?, by, note, items? }
export function buildSteps(entries = []) {
  const steps = [];
  for (const entry of entries) {
    const last = steps[steps.length - 1];
    // Failed card payments one after another become one step
    if (entry.status === 'failed' && last?.status === 'failed') {
      last.items.push(entry);
      last.until = entry.at;
      last.title = `${last.items.length} card payments failed`;
      continue;
    }
    // "Cancelled" and its refund / removed deferral, saved together
    if ((entry.status === 'refunded' || entry.status === 'deferred_cancelled') && last?.status === 'Cancelled' && sameMoment(last, entry)) {
      last.status = entry.status;
      last.title = entry.status === 'refunded' ? 'Cancelled and refunded' : 'Cancelled and deferral removed';
      last.note = last.note ?? entry.note;
      continue;
    }
    steps.push({
      phase: phaseOf(entry.status),
      status: entry.status,
      title: entry.status === 'failed' ? 'Card payment failed' : entry.label ?? entry.status,
      at: entry.at,
      by: entry.by,
      note: entry.note,
      items: entry.status === 'failed' ? [entry] : undefined,
    });
  }
  return steps;
}

// A step's details (its note, or each failed attempt) are folded away; the step's line opens them.
// A step without details is not clickable.
function Step({ step }) {
  const [open, setOpen] = useState(false);
  const folded = step.items?.length > 1;
  const hasDetails = folded || Boolean(step.note);
  const who = step.by && (
    <span className="text-secondary">
      {' · '}
      {step.by.fullName}
      {step.by.role ? ` (${ROLES[step.by.role] ?? step.by.role})` : ''}
    </span>
  );
  const time = (
    <span className="timeline-time">
      {formatDateTime(step.at)}
      {step.until && ` – ${formatDateTime(step.until).split(', ').pop()}`}
    </span>
  );

  return (
    <li className={`timeline-step tone-${toneOf(step.status)}${open ? ' is-open' : ''}`}>
      <span className="timeline-dot" aria-hidden="true" />
      <div className="timeline-body">
        {hasDetails ? (
          <button type="button" className="timeline-row timeline-toggle" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            <span>
              <Icon name="chevron-right" size={14} className="timeline-chevron" />
              <strong>{step.title}</strong>
              {who}
            </span>
            {time}
          </button>
        ) : (
          <div className="timeline-row timeline-plain">
            <span>
              <strong>{step.title}</strong>
              {who}
            </span>
            {time}
          </div>
        )}
        {open &&
          (folded ? (
            <ul className="timeline-items">
              {step.items.map((item, i) => (
                <li key={i}>
                  <span>{item.note}</span>
                  <span className="timeline-time">{formatDateTime(item.at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="timeline-note">{step.note}</p>
          ))}
      </div>
    </li>
  );
}

export function HistoryTimeline({ entries }) {
  const steps = buildSteps(entries);
  if (!steps.length) return <p className="text-callout text-secondary">No history yet.</p>;
  // One heading per phase, in the order they happened
  const groups = [];
  for (const step of steps) {
    const group = groups[groups.length - 1];
    if (group?.phase === step.phase) group.steps.push(step);
    else groups.push({ phase: step.phase, steps: [step] });
  }
  return (
    <div className="timeline">
      {groups.map((group, i) => (
        <section key={i} className="timeline-group">
          <h4 className="timeline-phase">{PHASES.find((p) => p.id === group.phase)?.title}</h4>
          <ol className="timeline-steps">
            {group.steps.map((step, j) => (
              <Step key={j} step={step} />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
