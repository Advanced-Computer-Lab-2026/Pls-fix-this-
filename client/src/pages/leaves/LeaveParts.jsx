// Sprint 3, sick leave: the pieces the leave pages share. The coordinator's two-week timeline and
// suggested split, the facts on a cover request, and the summary an advisor reads when they are back.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { Badge, Button, Notice, Panel } from '../../components/ui';
import { PersonAvatar } from '../../components/ui/PersonCell.jsx';
import './leaves.css';

const DAY = 24 * 60 * 60 * 1000;
const TIMELINE_DAYS = 14;
const first = (name) => name.split(' ')[0];
const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const shortDate = (date) => new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const startOfDay = (date) => new Date(date).setHours(0, 0, 0, 0);
const studentsIn = (groups) => groups.reduce((n, g) => n + g.students.length, 0);
const isPending = (offer) => offer.status === 'pending';

// --- The coordinator's list: who is away in the next two weeks, and whose students have no cover ------------

export function LeaveTimeline({ leaves }) {
  const open = (leaves ?? []).filter((l) => l.status !== 'ended');
  if (!open.length) return null;
  const today = startOfDay(Date.now());
  // The bar runs from today to the return date; a longer leave fills the line
  const width = (until) => Math.max(6, Math.min(100, ((new Date(until) - today) / DAY / TIMELINE_DAYS) * 100));
  return (
    <Panel title="Next two weeks" description="Who is away, and whether their students are looked after." className="leave-timeline">
      <div className="leave-line leave-scale" aria-hidden="true">
        <span />
        <div>
          <span>Today</span>
          <span>{shortDate(today + (TIMELINE_DAYS / 2) * DAY)}</span>
          <span>{shortDate(today + TIMELINE_DAYS * DAY)}</span>
        </div>
      </div>
      {open.map((l) => (
        <Link key={l.id} to={`/advisor-leaves/${l.id}`} className="leave-line leave-line-link">
          <span className="cell-two">
            <strong>{l.advisor.fullName}</strong>
            <span>Back {shortDate(l.expectedReturn)}</span>
          </span>
          <span className="leave-track">
            <span className={`leave-bar ${l.status === 'covered' ? 'is-covered' : 'is-gap'}`} style={{ width: `${width(l.expectedReturn)}%` }} />
            <span className="text-callout">{coverText(l)}</span>
          </span>
        </Link>
      ))}
    </Panel>
  );
}

// The same thing the bar's colour says, in words
function coverText(leave) {
  const covered = leave.groups.filter((g) => g.coverAdvisor);
  const waiting = leave.groups.filter((g) => !g.coverAdvisor);
  const total = many(studentsIn(leave.groups), 'student');
  if (leave.status === 'covered') return `${total}, covered by ${covered.map((g) => g.coverAdvisor.fullName).join(' and ')}`;
  if (!leave.groups.length) return 'Nobody asked yet';
  const soFar = covered.length ? `${studentsIn(covered)} of ${total} covered. ` : '';
  // A group every advisor declined needs the coordinator, so it is said before the ones still waiting
  if (waiting.some((g) => !g.offers.some(isPending))) return `${soFar}Everyone declined, ask someone else`;
  return `${soFar}Waiting for an answer from ${waiting.flatMap((g) => g.offers.filter(isPending)).map((o) => o.advisor.fullName).join(', ')}`;
}

// --- One leave: the suggested split --------------------------------------------------------------------------

// Every waiting student is in a group that at least one advisor can still accept: nothing to arrange now
export const everyoneAsked = (leave) => {
  const asked = new Set(leave.groups.filter((g) => g.offers.some(isPending)).flatMap((g) => g.students.map((s) => s.id)));
  return leave.studentsWaiting.length > 0 && leave.studentsWaiting.every((s) => asked.has(s.id));
};

// groups: GET /advisor-leaves/:id/suggested-groups. onUse fills the editor with them; nothing is sent
// until the coordinator sends the requests
export function SuggestedSplit({ groups, advisors, onUse }) {
  if (!groups?.length || !advisors?.length) return null;
  const nameOf = (id) => advisors.find((a) => a.id === id)?.fullName;
  return (
    <Notice
      title="Suggested split"
      action={
        <Button variant="primary" size="sm" onClick={onUse}>
          Use this split
        </Button>
      }
    >
      {groups.map((g, i) => (
        <span key={i} className="leave-suggestion">
          {many(g.students.length, 'student')}: ask {g.candidates.map(nameOf).filter(Boolean).join(' or ')}
        </span>
      ))}
      <span className="leave-suggestion text-secondary">Advisors with the fewest students come first, and students on probation are shared out.</span>
    </Notice>
  );
}

// How many students an advisor has, and how many they would have with this group
export function AdvisorLoad({ now, adding }) {
  if (!adding) return <span className="text-footnote text-secondary">{many(now, 'student')}</span>;
  return (
    <span className="text-footnote text-secondary">
      {now} now, <strong>{now + adding}</strong> with cover
    </span>
  );
}

// --- A cover request: what the advisor is agreeing to --------------------------------------------------------

function Figure({ value, children }) {
  return (
    <span className="figure">
      <span className="figure-value">{value}</span>
      <span className="figure-label">{children}</span>
    </span>
  );
}

export function CoverFacts({ offer, report }) {
  if (!report) return null;
  const ids = new Set(offer.students.map((s) => s.studentId));
  const students = report.filter((s) => ids.has(s.studentId));
  // A slot change is the request an advisor can answer; the others wait on the coordinator
  const startWith = students.find((s) => s.waitingRequests.includes('slot_change'));
  return (
    <div className="stack-sm">
      <div className="figures leave-figures">
        <Figure value={`${offer.myStudentCount} → ${offer.myStudentCount + offer.students.length}`}>your students, until {shortDate(offer.expectedReturn)}</Figure>
        <Figure value={students.filter((s) => s.waitingRequests.length).length}>with requests waiting</Figure>
        <Figure value={students.filter((s) => s.academicStanding === 'probation').length}>on probation</Figure>
      </div>
      <p className="text-callout text-secondary">
        {startWith && (
          <>
            Start with <strong>{startWith.fullName}</strong>, who is waiting for a slot change.{' '}
          </>
        )}
        {offer.alsoAsked.length > 0 && `Also sent to ${offer.alsoAsked.join(' and ')}; the first to accept covers them. `}
        They go back by themselves when the leave ends.
      </p>
    </div>
  );
}

// --- The advisor is back: what changed, and who needs them first ---------------------------------------------

function StudentRow({ student, text, children }) {
  return (
    <li className="leave-return-row">
      <PersonAvatar name={student.fullName} />
      <span className="cell-two">
        <strong>{student.fullName}</strong>
        <span>{text}</span>
      </span>
      {children}
    </li>
  );
}

// returned: GET /advisor-leaves/mine. Shown until Done; then the form to file a leave is back
export function WelcomeBack({ leave, returned, onDone }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const { days, covers, total, changed, same, needs } = returned;
  // A cover that started before its students' standing was recorded has nothing to compare with
  const known = changed.length + same.length > 0;

  async function done() {
    setSaving(true);
    setError('');
    try {
      await api.patch(`/advisor-leaves/${leave.id}/return-seen`);
      onDone();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  return (
    <div className="stack">
      {error && <Notice tone="danger">{error}</Notice>}
      <Panel
        title="Welcome back"
        description={`You were away ${many(days, 'day')}, until ${formatDate(leave.endedAt)}. ${covers.join(' and ')} covered your students, and ${total === 1 ? 'your student is' : `all ${total} are`} yours again.`}
        actions={
          <Button loading={saving} onClick={done}>
            Done
          </Button>
        }
      >
        <div className="figures leave-figures">
          <Figure value={needs.length}>need you now</Figure>
          {known && <Figure value={changed.length}>changed while you were away</Figure>}
          {known && <Figure value={same.length}>stayed the same</Figure>}
        </div>
      </Panel>
      <div className={known ? 'columns-2' : undefined}>
        <Panel title="Needs you now">
          {needs.length ? (
            <ul className="rows">
              {needs.map((s) => (
                <StudentRow key={s.studentId} student={s} text={`${s.onProbation ? 'On probation. ' : ''}${s.step}`}>
                  <Button size="sm" variant="secondary" to={`/advising/${s.studentId}`} aria-label={`Open ${s.fullName}`}>
                    Open
                  </Button>
                </StudentRow>
              ))}
            </ul>
          ) : (
            <p className="text-callout text-secondary">Nothing is waiting on you.</p>
          )}
        </Panel>
        {known && (
          <Panel title="While you were away">
            <ul className="rows">
              {changed.map((s) => (
                <StudentRow key={s.studentId} student={s} text={`${s.changes.join('. ')}.`}>
                  <Badge>{`With ${first(s.coverName)}`}</Badge>
                </StudentRow>
              ))}
              {same.length > 0 && <li className="text-callout text-secondary">No change for {same.map((s) => s.fullName).join(', ')}.</li>}
            </ul>
          </Panel>
        )}
      </div>
    </div>
  );
}
