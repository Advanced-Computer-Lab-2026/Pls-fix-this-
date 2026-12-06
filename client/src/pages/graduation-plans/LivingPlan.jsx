// The Living plan: an accepted graduation plan compared with what really happened. The accepted
// plan never changes. When a planned course was failed, not taken, or blocked by one of those, the
// student sees where each one can go instead (next semester, a Summer round, with the bachelor, or
// an extra semester), picks one (the best one is recommended), and sees their new path next to the
// accepted plan. Their Advisor and the Coordinators see the chosen path read-only.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api.js';
import { useSession } from '../../session/SessionContext.jsx';
import { Button, Icon, Notice, Skeleton, useToast } from '../../components/ui';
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
  failed: { label: 'Failed', tone: 'bad', icon: 'close' },
  notTaken: { label: 'Not taken', tone: 'bad', icon: 'minus' },
  blocked: { label: 'Blocked', tone: 'warn', icon: 'alert' },
  planned: { label: 'Planned', tone: 'neutral', icon: null },
  doneEarly: { label: 'Done early', tone: 'good', icon: 'check' },
};
const CHANGE = {
  retake: { label: 'Retake', tone: 'accent' },
  moved: { label: 'Moved', tone: 'accent' },
  pushed: { label: 'Pushed', tone: 'warn' },
  swapped: { label: 'Swapped elective', tone: 'accent' },
};
const PHASE = { ended: 'Done', running: 'Now', ahead: '' };

function reasonText(issue) {
  const where = issue.plannedTerm ? `${issue.plannedTerm.season} ${issue.plannedTerm.academicYear}` : null;
  if (issue.reason === 'failed') return `Failed${issue.grade ? ` (${issue.grade})` : ''}${where ? ` in ${where}` : ''}`;
  if (issue.reason === 'notTaken') return `Not taken${where ? ` in ${where}` : ''}`;
  return `Can't be taken in ${where}: needs ${issue.because}`;
}

const selectionKey = (recovery) =>
  JSON.stringify((recovery?.issues ?? []).map((i) => [i.courseCode, i.selected?.name ?? null]));

// mode follows the viewer: a student works on their own path, staff only look at it
export function LivingPlan({ studentId, testId = 'living-plan' }) {
  const { user } = useSession();
  const isStudent = user?.role === 'student';
  const toast = useToast();
  const [recovery, setRecovery] = useState(undefined); // undefined: loading, null: nothing to show
  const [savedKey, setSavedKey] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const path = isStudent ? '/plan-recovery/mine' : `/plan-recovery/students/${studentId}`;
    api
      .get(path)
      .then((data) => {
        if (cancelled) return;
        setRecovery(data.recovery ?? null);
        setSavedKey(data.recovery?.savedAt ? selectionKey(data.recovery) : null);
      })
      .catch(() => !cancelled && setRecovery(null)); // no accepted plan this viewer may see
    return () => {
      cancelled = true;
    };
  }, [isStudent, studentId]);

  // The student's current picks (the ones they clicked, not the recommended defaults)
  const picksWith = useCallback(
    (courseCode, option) => [
      ...recovery.issues
        .filter((i) => i.chosen && i.courseCode !== courseCode)
        .map((i) => ({ courseCode: i.courseCode, academicYear: i.selected.academicYear, season: i.selected.season })),
      ...(option ? [{ courseCode, academicYear: option.academicYear, season: option.season }] : []),
    ],
    [recovery]
  );

  async function pick(courseCode, option) {
    setBusy(true);
    setError('');
    try {
      const data = await api.post('/plan-recovery/mine/preview', { choices: picksWith(courseCode, option) });
      setRecovery(data.recovery);
      if (data.recovery.droppedChoices?.length) {
        toast.info(`${data.recovery.droppedChoices.join(', ')} went back to the recommended option: your earlier pick no longer fits.`);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    setError('');
    try {
      const choices = recovery.issues
        .filter((i) => i.selected)
        .map((i) => ({ courseCode: i.courseCode, academicYear: i.selected.academicYear, season: i.selected.season }));
      const data = await api.put('/plan-recovery/mine', { choices });
      setRecovery(data.recovery);
      setSavedKey(selectionKey(data.recovery));
      toast.success('Your path is saved. Your Advisor has been told.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (recovery === undefined) return <Skeleton width="100%" height="6rem" radius="var(--radius-lg)" />;
  if (!recovery) return null;

  if (recovery.status === 'onTrack') {
    return (
      <div className="lp-ontrack" data-testid={`${testId}-on-track`}>
        <Icon name="check" size={18} />
        <span>
          <strong>On track.</strong>{' '}
          {isStudent ? 'Everything so far went as planned: you follow your accepted plan.' : 'Everything so far went as planned.'}
        </span>
      </div>
    );
  }

  const dirty = selectionKey(recovery) !== savedKey;
  return (
    <section className="lp" data-testid={testId} aria-label="Living plan">
      <header className="lp-head">
        <div>
          <p className="lp-eyebrow">Living plan</p>
          <h2>{isStudent ? 'Your plan is off track: choose how to get back' : 'This plan is off track'}</h2>
          <p className="lp-sub">
            The accepted plan stays exactly as it was. {isStudent ? 'Pick' : 'The student picks'} where each affected course
            goes now; the new path is shown next to the accepted one.
          </p>
        </div>
        <Outlook recovery={recovery} testId={testId} />
      </header>

      {error && <Notice tone="danger">{error}</Notice>}

      <div className="lp-issues">
        {recovery.issues.map((issue) => (
          <IssueCard key={issue.courseCode} issue={issue} editable={isStudent && recovery.canChoose} busy={busy} onPick={pick} testId={testId} />
        ))}
      </div>

      {recovery.projected.warnings.length > 0 && (
        <Notice tone="warning" title="Check with your Advisor">
          <ul className="lp-warnings">
            {recovery.projected.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Notice>
      )}

      {isStudent && recovery.canChoose && (
        <div className="lp-savebar">
          <span className="text-footnote text-secondary">
            {recovery.savedAt && !dirty
              ? `Saved ${new Date(recovery.savedAt).toLocaleString()}`
              : recovery.savedAt
                ? 'You changed your path since you last saved it'
                : 'Nothing chosen yet: the recommended options are shown'}
          </span>
          <Button variant="primary" icon="check" onClick={save} loading={busy} disabled={busy || !dirty} data-testid={`${testId}-save`}>
            Continue with this path
          </Button>
        </div>
      )}
      {!isStudent && (
        <p className="text-footnote text-secondary">
          {recovery.savedAt
            ? `Path chosen by the student on ${new Date(recovery.savedAt).toLocaleString()}.`
            : 'The student has not chosen a path yet: the recommended options are shown.'}
        </p>
      )}

      <Timeline recovery={recovery} testId={testId} />
    </section>
  );
}

// "Graduating: semester 10 → 11"
function Outlook({ recovery, testId }) {
  const before = recovery.original;
  const after = recovery.projected;
  return (
    <div className={`lp-outlook${after.graduatesOnTime ? ' is-good' : ' is-bad'}`} data-testid={`${testId}-outlook`}>
      <span className="lp-outlook-label">Last semester</span>
      <span className="lp-outlook-value">
        <span className="lp-was">{before.lastSemester ?? '—'}</span>
        <Icon name="chevron-right" size={16} />
        <strong>{after.lastSemester ?? '—'}</strong>
      </span>
      <span className="lp-outlook-note">{after.graduatesOnTime ? 'Still graduating on time' : 'Graduating late'}</span>
    </div>
  );
}

function IssueCard({ issue, editable, busy, onPick, testId }) {
  const recommended = issue.options.find((o) => o.recommended);
  return (
    <article className="lp-issue" data-testid={`${testId}-issue`}>
      <div className="lp-issue-head">
        <div>
          <span className="lp-code">{issue.courseCode}</span> <span>{issue.courseName}</span>
          {issue.creditHours != null && <span className="lp-muted"> · {issue.creditHours} h</span>}
        </div>
        <span className={`lp-tag is-${issue.reason === 'blocked' ? 'warn' : 'bad'}`}>{reasonText(issue)}</span>
      </div>
      {issue.recommendation && recommended && (
        <p className="lp-reco">
          <Icon name="info" size={16} /> {recommended.name}. {issue.recommendation.replace(/^Recommended: /, '')}
        </p>
      )}
      {issue.options.length === 0 ? (
        <p className="lp-muted">No term in the plan can take this course. Talk to your Advisor (an exit exam may apply).</p>
      ) : (
        <div className="lp-options" role="radiogroup" aria-label={`Where to take ${issue.courseCode}`}>
          {issue.options.map((option) => {
            const selected = issue.selected?.name === option.name;
            return (
              <button
                key={option.kind}
                type="button"
                role="radio"
                aria-checked={selected}
                className={`lp-option${selected ? ' is-selected' : ''}${option.recommended ? ' is-recommended' : ''}`}
                disabled={!editable || busy}
                onClick={() => !selected && onPick(issue.courseCode, option)}
                data-testid={`${testId}-option`}
              >
                <span className="lp-option-top">
                  <Icon name={KIND_ICON[option.kind]} size={16} />
                  <span className="lp-option-kind">{KIND_LABEL[option.kind]}</span>
                  {option.recommended && <span className="lp-badge">Best</span>}
                </span>
                <span className="lp-option-term">{option.name}</span>
                <span className="lp-option-meta">
                  Semester {option.semester} · ends semester {option.graduationSemester ?? '—'}
                </span>
                <span className={`lp-option-meta ${option.graduatesOnTime ? 'is-good' : 'is-bad'}`}>
                  {option.graduatesOnTime ? 'On time' : 'Late graduation'}
                  {option.pushedCourses.length > 0 && ` · moves ${option.pushedCourses.join(', ')}`}
                </span>
                {option.swappedElectives?.length > 0 && (
                  <span className="lp-option-meta">
                    Swaps {option.swappedElectives.map((s) => `${s.from} → ${s.to}`).join(', ')}
                  </span>
                )}
                {!option.bachelorEligible && <span className="lp-option-meta is-bad">Bachelor not eligible</span>}
                {option.warnings.length > 0 && option.bachelorEligible && (
                  <span className="lp-option-meta is-warn">{option.warnings.length} thing{option.warnings.length === 1 ? '' : 's'} to check</span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </article>
  );
}

// The accepted plan and the new path, term by term, side by side
function Timeline({ recovery, testId }) {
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
    return [...byName.values()].sort((a, b) => a.order - b.order);
  }, [recovery]);

  return (
    <div className="lp-timeline" data-testid={`${testId}-timeline`}>
      <div className="lp-row lp-row-head" aria-hidden="true">
        <span />
        <span>Accepted plan</span>
        <span>New path</span>
      </div>
      {rows.map((row) => (
        <div key={row.name} className={`lp-row is-${row.phase}`}>
          <div className="lp-when">
            <span className="lp-when-name">{row.name}</span>
            <span className="lp-muted">
              {row.semester != null ? `Semester ${row.semester}` : ''}
              {PHASE[row.phase] ? ` · ${PHASE[row.phase]}` : ''}
              {row.after?.added ? ' · Added term' : ''}
            </span>
            {row.after?.isBachelor && <span className="lp-tag is-accent">Bachelor</span>}
          </div>
          <TermCell term={row.before} side="before" />
          <TermCell term={row.after} side="after" />
        </div>
      ))}
    </div>
  );
}

function TermCell({ term, side }) {
  if (!term || !term.courses.length) return <div className="lp-cell is-empty">—</div>;
  return (
    <ul className="lp-cell">
      {term.courses.map((course) => {
        const outcome = side === 'before' || term.phase === 'ended' ? OUTCOME[course.outcome] : null;
        const change = side === 'after' ? CHANGE[course.change] : null;
        return (
          <li key={course.courseCode} className={`lp-course${change ? ` is-${change.tone}` : ''}${outcome && outcome.tone === 'bad' ? ' is-struck' : ''}`}>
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
                {course.because
                  ? course.because === 'BACH 800'
                    ? ' · bachelor semester full'
                    : ` · needs ${course.because}`
                  : ''}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
