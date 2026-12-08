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
// Students graduate after semester 10 (graduation_plans.rules GRADUATION_SEMESTER)
const GRADUATION_SEMESTER = 10;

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
  const [openCode, setOpenCode] = useState(null); // the course whose options are open
  const [showFull, setShowFull] = useState(false); // the full plans side by side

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

  const issues = recovery.issues;
  const editable = isStudent && recovery.canChoose;
  const dirty = selectionKey(recovery) !== savedKey;
  const changedTerms = changedTermsOf(recovery);
  const before = recovery.original.lastSemester;
  const after = recovery.projected.lastSemester;
  const headline =
    `${issues.length} course${issues.length === 1 ? '' : 's'} changed. ` +
    (after === before ? "Graduation didn't." : `Graduation moves to semester ${after}.`);

  return (
    <section className="lp" data-testid={testId} aria-label="Living plan">
      <header className="lp-head">
        <div>
          <p className="lp-eyebrow">Living plan</p>
          <h2>{headline}</h2>
          <p className="lp-sub">
            Only what changes is shown here. The accepted plan stays exactly as it was
            {editable ? '; use Change to pick another option for a course.' : '.'}
          </p>
        </div>
      </header>

      <Summary recovery={recovery} changedTerms={changedTerms} testId={testId} />

      {error && <Notice tone="danger">{error}</Notice>}

      <div className="lp-diffs">
        {issues.map((issue) => (
          <DiffRow
            key={issue.courseCode}
            issue={issue}
            recovery={recovery}
            open={openCode === issue.courseCode}
            onToggle={() => setOpenCode(openCode === issue.courseCode ? null : issue.courseCode)}
            editable={editable}
            busy={busy}
            onPick={pick}
            testId={testId}
          />
        ))}
      </div>

      {changedTerms.length > 0 && <ChangedTerms terms={changedTerms} testId={testId} />}

      {recovery.projected.warnings.length > 0 && (
        <Notice tone="warning" title="Check with your Advisor">
          <ul className="lp-warnings">
            {recovery.projected.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Notice>
      )}

      <div className="lp-foot">
        <button type="button" className="lp-link" aria-expanded={showFull} onClick={() => setShowFull(!showFull)} data-testid={`${testId}-full-toggle`}>
          {showFull ? 'Hide the full plan' : 'Show the full plan side by side'}
          <Icon name={showFull ? 'chevron-up' : 'chevron-down'} size={16} />
        </button>
        <div className="lp-foot-actions">
          <span className="text-footnote text-secondary">
            {isStudent
              ? recovery.savedAt && !dirty
                ? `Saved ${new Date(recovery.savedAt).toLocaleString()}`
                : recovery.savedAt
                  ? 'You changed your path since you last saved it'
                  : 'Nothing saved yet: the recommended options are shown'
              : recovery.savedAt
                ? `Path chosen by the student on ${new Date(recovery.savedAt).toLocaleString()}`
                : 'The student has not chosen a path yet: the recommended options are shown'}
          </span>
          {editable && (
            <Button variant="primary" icon="check" onClick={save} loading={busy} disabled={busy || !dirty} data-testid={`${testId}-save`}>
              Continue with this path
            </Button>
          )}
        </div>
      </div>

      {showFull && <Timeline recovery={recovery} testId={testId} />}
    </section>
  );
}

// The terms of the new path that differ from the accepted plan: courses added (retaken, moved,
// pushed or swapped in) and courses that left them. Terms that have ended never change.
function changedTermsOf(recovery) {
  const originalByName = new Map(recovery.original.terms.map((t) => [t.name, t]));
  const projectedByName = new Map(recovery.projected.terms.map((t) => [t.name, t]));
  const names = [...new Set([...originalByName.keys(), ...projectedByName.keys()])];
  return names
    .map((name) => {
      const before = originalByName.get(name);
      const after = projectedByName.get(name);
      const phase = after?.phase ?? before?.phase;
      if (phase === 'ended') return null;
      const afterCodes = new Set((after?.courses ?? []).map((c) => c.courseCode));
      const added = (after?.courses ?? []).filter((c) => c.change);
      const removed = (before?.courses ?? []).filter((c) => !afterCodes.has(c.courseCode));
      if (!added.length && !removed.length) return null;
      return {
        name,
        order: (after ?? before).order,
        semester: after?.semester ?? before?.semester ?? null,
        isBachelor: Boolean(after?.isBachelor),
        added: after?.added ?? false,
        kept: (after?.courses ?? []).filter((c) => !c.change),
        addedCourses: added,
        removedCourses: removed,
        creditHours: after?.creditHours ?? 0,
        maxHours: after?.maxHours ?? null,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.order - b.order);
}

// The accepted plan's bachelor semester (where BACH 800 was planned), or null
const bachelorTermOf = (terms) => terms.find((t) => t.courses.some((c) => c.courseCode === 'BACH 800'))?.name ?? null;

// Graduation, the bachelor semester and how many terms change, each before -> after
function Summary({ recovery, changedTerms, testId }) {
  const before = recovery.original.lastSemester;
  const after = recovery.projected.lastSemester;
  const bachelorBefore = bachelorTermOf(recovery.original.terms);
  const bachelor = recovery.projected.bachelor;
  const openTerms = recovery.projected.terms.filter((t) => t.phase !== 'ended').length;
  return (
    <dl className="lp-summary" data-testid={`${testId}-summary`}>
      <div className={`lp-summary-item ${recovery.projected.graduatesOnTime ? 'is-good' : 'is-bad'}`}>
        <dt>Graduation</dt>
        <dd>Semester {after ?? '—'}</dd>
        <dd className="lp-summary-note">
          {after === before ? 'Same as the accepted plan' : `Was semester ${before}`}
          {recovery.projected.graduatesOnTime ? ' · on time' : ' · late'}
        </dd>
      </div>
      <div className="lp-summary-item">
        <dt>Bachelor</dt>
        <dd>{bachelor ? bachelor.term.name : bachelorBefore ? '—' : 'Done'}</dd>
        <dd className="lp-summary-note">
          {!bachelor
            ? 'Nothing to place'
            : bachelor.term.name === bachelorBefore
              ? `Unchanged${bachelor.eligible ? ' · eligible' : ' · not eligible'}`
              : `Moved from ${bachelorBefore}${bachelor.eligible ? ' · eligible' : ' · not eligible'}`}
        </dd>
      </div>
      <div className="lp-summary-item">
        <dt>Terms touched</dt>
        <dd>
          {changedTerms.length} of {openTerms}
        </dd>
        <dd className="lp-summary-note">{changedTerms.map((t) => t.name).join(' · ') || 'None'}</dd>
      </div>
    </dl>
  );
}

// One affected course: where the accepted plan had it, where it goes now, and its options on demand
function DiffRow({ issue, recovery, open, onToggle, editable, busy, onPick, testId }) {
  const planned = issue.plannedTerm ? `${issue.plannedTerm.season} ${issue.plannedTerm.academicYear}` : null;
  const plannedSemester = planned ? recovery.original.terms.find((t) => t.name === planned)?.semester : null;
  const optionsId = `${testId}-options-${issue.courseCode.replace(/\s+/g, '-')}`;
  return (
    <article className={`lp-diff${open ? ' is-open' : ''}`} data-testid={`${testId}-issue`}>
      <div className="lp-diff-row">
        <div className="lp-diff-course">
          <span className="lp-diff-code">{issue.courseCode}</span>
          <span className="lp-muted">{issue.courseName}</span>
          <span className={`lp-tag is-${issue.reason === 'blocked' ? 'warn' : 'bad'}`}>
            {issue.reason === 'failed' ? `Failed${issue.grade ? ` ${issue.grade}` : ''}` : issue.reason === 'notTaken' ? 'Not taken' : `Needs ${issue.because}`}
          </span>
        </div>
        <div className="lp-diff-box is-was">
          <span className="lp-diff-label">Was</span>
          <span className="lp-diff-term">{planned ? `${planned}${plannedSemester ? ` · sem ${plannedSemester}` : ''}` : 'Not in the plan'}</span>
        </div>
        <Icon name="chevron-right" size={22} className="lp-diff-arrow" />
        <div className="lp-diff-box is-now">
          <span className="lp-diff-label">Now</span>
          <span className="lp-diff-term">
            {issue.selected ? `${issue.selected.name}` : 'No place found'}
          </span>
          {issue.selected && <span className="lp-diff-kind">{KIND_LABEL[issue.selected.kind]}</span>}
        </div>
        <Button
          variant="secondary"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={optionsId}
          disabled={!issue.options.length}
          data-testid={`${testId}-change`}
        >
          {editable ? 'Change' : 'Options'} ({issue.options.length})
        </Button>
      </div>
      {open && (
        <div className="lp-diff-options" id={optionsId}>
          {issue.recommendation && (
            <p className="lp-pick">
              <strong>Our pick:</strong> {issue.options.find((o) => o.recommended)?.name}.{' '}
              {issue.recommendation.replace(/^Recommended: /, '').replace(/^./, (c) => c.toUpperCase())}
            </p>
          )}
          <ChoiceGrid issue={issue} currentSemester={recovery.student.currentSemester} editable={editable} busy={busy} onPick={onPick} testId={testId} />
        </div>
      )}
    </article>
  );
}

// "Graduate sem 10 · on time" as a bar: one block per semester from now, late ones red
function GraduationBar({ from, to, onTime }) {
  if (to == null) return null;
  const blocks = Array.from({ length: Math.max(to - from + 1, 1) }, (_, i) => from + i);
  const late = Math.max(to - GRADUATION_SEMESTER, 0);
  return (
    <span className={`lp-gradbar ${onTime ? 'is-good' : 'is-bad'}`}>
      <span className="lp-gradbar-blocks" aria-hidden="true">
        {blocks.map((semester) => (
          <span key={semester} className={semester > GRADUATION_SEMESTER ? 'is-late' : ''} />
        ))}
      </span>
      {onTime ? `Graduate sem ${to} · on time` : `Graduate sem ${to} · ${late} late`}
    </span>
  );
}

// What else an option changes, in a few words
function consequence(option) {
  const parts = [];
  if (option.pushedCourses.length) parts.push(`Moves ${option.pushedCourses.join(', ')}`);
  if (option.swappedElectives?.length) parts.push(`Swaps ${option.swappedElectives.map((s) => `${s.from} → ${s.to}`).join(', ')}`);
  if (!option.bachelorEligible) parts.push('Bachelor not eligible');
  else if (option.warnings.length) parts.push(`${option.warnings.length} thing${option.warnings.length === 1 ? '' : 's'} to check with your Advisor`);
  return parts.length ? parts.join(' · ') : 'Nothing else moves';
}

function ChoiceGrid({ issue, currentSemester, editable, busy, onPick, testId }) {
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
              {option.recommended && <span className="lp-badge">Recommended</span>}
            </span>
            <span className="lp-choice-term">{option.name}</span>
            <GraduationBar from={currentSemester} to={option.graduationSemester} onTime={option.graduatesOnTime} />
            <span className="lp-muted">{consequence(option)}</span>
          </button>
        );
      })}
    </div>
  );
}

// Each changed term in one line: what it keeps, what it gains and what leaves it
function ChangedTerms({ terms, testId }) {
  return (
    <div className="lp-glance" data-testid={`${testId}-changed-terms`}>
      <p className="lp-glance-title">Changed terms, at a glance</p>
      <div className="lp-glance-grid">
        {terms.map((term) => (
          <div key={term.name} className="lp-glance-term">
            <span className="lp-glance-name">
              {term.name}
              {term.semester != null ? ` · sem ${term.semester}` : ''}
              {term.isBachelor ? ' · Bachelor' : ''}
              {term.added ? ' · added term' : ''}
            </span>
            <span className="lp-glance-courses">
              {term.kept.map((c) => c.courseCode).join(' · ')}
              {term.kept.length > 0 && (term.addedCourses.length > 0 || term.removedCourses.length > 0) ? ' · ' : ''}
              {term.addedCourses.map((c, i) => (
                <span key={c.courseCode} className="lp-plus" title={c.from ? `From ${c.from}` : undefined}>
                  {i > 0 ? ' · ' : ''}+ {c.courseCode}
                  {c.replaces ? ` (instead of ${c.replaces})` : ''}
                </span>
              ))}
              {term.removedCourses.map((c, i) => (
                <span key={c.courseCode} className="lp-minus">
                  {i > 0 || term.addedCourses.length ? ' · ' : ''}− {c.courseCode}
                </span>
              ))}
              {!term.kept.length && !term.removedCourses.length ? ' (was empty)' : ''}
            </span>
            <span className="lp-muted">
              {term.isBachelor
                ? 'Bachelor semester: up to 2 core and 2 humanities'
                : term.maxHours != null
                  ? `${term.creditHours} of ${term.maxHours} credit hours`
                  : `${term.creditHours} credit hours`}
            </span>
          </div>
        ))}
      </div>
    </div>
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
