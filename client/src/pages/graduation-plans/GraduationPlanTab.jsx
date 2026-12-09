// Reqs 103-107: the student's assigned Advisor builds their graduation plan: every remaining course
// assigned to a term from the next one until semester 10 (a Summer after each Spring), adding
// semesters when the courses do not fit by then (the student then does not graduate on time).
// The plan is kept as a private draft, can be deleted, and is submitted when finished (then it is
// read-only). A tab on the advising details page. The checks shown here are hints while choosing;
// the server re-checks everything.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { Button, ConfirmDialog, EmptyState, Icon, Notice, Skeleton, useToast } from '../../components/ui';
import './graduationPlans.css';
// The Living plan: an accepted plan compared with what really happened, and the way back on track
import { LivingPlanLink } from './LivingPlan.jsx';

// "Summer Round 1" -> "Summer": the catalogue's offering seasons are Winter, Spring and Summer
const termOf = (season) => (season.startsWith('Summer') ? 'Summer' : season);
const sumHours = (courses) => courses.reduce((sum, c) => sum + c.creditHours, 0);
export const PLAN_TONES = { Draft: 'neutral', Submitted: 'warning', Accepted: 'success', Rejected: 'danger' };
// A draft or a plan the Coordinator rejected can still be changed by the Advisor (104, 113)
const isEditable = (plan) => plan.status === 'Draft' || plan.status === 'Rejected';

// Every "bachelor" in a text shown in bold (any case: Bachelor, bachelor, bachelor-eligible...)
export function Bach({ children }) {
  if (typeof children !== 'string') return children ?? null;
  return children.split(/(bachelor)/i).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));
}

// Course codes as small chips; a long list shows the first few and a "+N more" toggle
//   items: [{ code, note? }] (the note, e.g. "now in Spring 2027/2028", shows after the code)
function CodeChips({ items, max = 6 }) {
  const [all, setAll] = useState(false);
  const shown = all || items.length <= max + 1 ? items : items.slice(0, max);
  return (
    <span className="gp-chips">
      {shown.map(({ code, note }) => (
        <span key={code} className="gp-chip">
          <strong>{code}</strong>
          {note && <span className="gp-chip-note">{note}</span>}
        </span>
      ))}
      {items.length > shown.length && (
        <button type="button" className="gp-chip gp-chip-more" onClick={() => setAll(true)}>
          +{items.length - shown.length} more
        </button>
      )}
      {all && items.length > max + 1 && (
        <button type="button" className="gp-chip gp-chip-more" onClick={() => setAll(false)}>
          Show less
        </button>
      )}
    </span>
  );
}

// Req 59 in the plan: why the student is not bachelor-eligible by the bachelor semester, as at most
// three short lines: courses placed too late (move them earlier), courses not placed yet, and too
// many failed courses
function EligibilityNotice({ eligibility, bachelorName, choices }) {
  const missing = [...eligibility.missingEnglish, ...eligibility.incompleteCourses];
  const tooLate = missing.filter((code) => choices[code]).map((code) => ({ code, note: `now in ${choices[code]}` }));
  const unplaced = missing.filter((code) => !choices[code]).map((code) => ({ code }));
  const failed = eligibility.failedCourses ?? [];
  return (
    <Notice tone="warning" title={<>Not <strong>bachelor</strong>-eligible by {bachelorName}</>}>
      <p className="gp-why">These must be passed or placed in a term before it.</p>
      <dl className="gp-reasons">
        {tooLate.length > 0 && (
          <div>
            <dt>Move earlier</dt>
            <dd><CodeChips items={tooLate} /></dd>
          </div>
        )}
        {unplaced.length > 0 && (
          <div>
            <dt>Not placed yet ({unplaced.length})</dt>
            <dd><CodeChips items={unplaced} /></dd>
          </div>
        )}
        {failed.length > 2 && (
          <div>
            <dt>Too many failed (at most 2)</dt>
            <dd><CodeChips items={failed.map((code) => ({ code }))} /></dd>
          </div>
        )}
      </dl>
    </Notice>
  );
}

// Req 113: the Coordinator's response note on an accepted or rejected plan
function DecisionNote({ plan, testId }) {
  if (!plan?.decision) return null;
  const { decidedBy, decidedAt, responseNote } = plan.decision;
  return (
    <div className={`notice ${plan.status === 'Rejected' ? 'notice-danger' : 'notice-success'}`} data-testid={`${testId}-decision`}>
      <p className="gplan-errors-title">
        {plan.status} by {decidedBy?.fullName ?? 'the Coordinator'} · {new Date(decidedAt).toLocaleString()}
      </p>
      <p className="gplan-decision-note"><Bach>{responseNote}</Bach></p>
    </div>
  );
}

// leaveGuardRef: optional ref the page fills with an async "save before leaving" check; it answers
// { ok: true } once nothing is unsaved, or { ok: false, message } when the draft could not be saved
export function GraduationPlanTab({ studentId, testId = 'graduation-plan', leaveGuardRef }) {
  const [planning, setPlanning] = useState(null);
  const [error, setError] = useState('');

  // extraSemesters: the plan's terms with that many semesters added (left out: the saved plan's)
  const load = useCallback(
    (extraSemesters) =>
      api
        .get(`/graduation-plans/students/${studentId}/planning`, extraSemesters != null ? { extraSemesters } : undefined)
        .then((data) => setPlanning(data.planning)),
    [studentId]
  );

  useEffect(() => {
    let cancelled = false;
    setPlanning(null);
    setError('');
    api
      .get(`/graduation-plans/students/${studentId}/planning`)
      .then((data) => !cancelled && setPlanning(data.planning))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [studentId]);

  if (error) {
    return (
      <p role="alert" className="notice notice-danger" data-testid={`${testId}-error`}>
        {error}
      </p>
    );
  }
  if (!planning) return <PlanSkeleton />;

  // Only the student's assigned Advisor works on the plan; a draft stays private to them
  // Another Advisor: the submitted plan read-only, or why there is nothing to see yet
  if (!planning.assignedToYou) {
    if (planning.graduationPlan) return <PlanView plan={planning.graduationPlan} testId={testId} />;
    const advisorName = planning.assignedAdvisor?.fullName;
    return (
      <EmptyState
        icon="history"
        title={planning.hasPlan ? 'Graduation plan not submitted yet' : 'No graduation plan yet'}
      >
        {planning.hasPlan
          ? `${advisorName ?? "The student's Advisor"} is still working on it. It appears here once it is submitted.`
          : advisorName
            ? `${advisorName}, this student's Advisor, hasn't made one yet.`
            : 'This student has no assigned Advisor yet.'}
      </EmptyState>
    );
  }

  const saved = (graduationPlan) => setPlanning({ ...planning, hasPlan: true, graduationPlan });
  const plan = planning.graduationPlan;
  const builder = (
    <PlanBuilder
      key={plan?.id ?? 'new'}
      planning={planning}
      plan={plan && isEditable(plan) ? plan : null}
      studentId={studentId}
      testId={testId}
      onSaved={saved}
      onDeleted={() => load(0)}
      onChangeExtraSemesters={load}
      leaveGuardRef={leaveGuardRef}
    />
  );

  // Req 104: the assigned Advisor keeps editing the plan while it is a draft (or was rejected)
  if (!plan || isEditable(plan)) return builder;
  return <PlanView plan={plan} testId={testId} />;
}

// courseCode -> term name ("Spring 2026/2027"), from a saved plan
function choicesOf(plan) {
  const choices = {};
  for (const term of plan?.terms ?? []) {
    for (const course of term.courses) choices[course.courseCode] = term.name;
  }
  return choices;
}

const sameChoices = (a, b) => {
  const set = (c) => Object.entries(c).filter(([, term]) => term).sort().join('|');
  return set(a) === set(b);
};

// The bachelor semester: besides the project, at most 2 core courses and 2 humanities (German,
// Seminar, Introduction to Management, Project Management); no hour limit (they are extra hours)
const BACHELOR_MAX = { core: 2, huma: 2 };
const isBachelorHuma = (code = '') => ['DE', 'HUMA', 'MNGT'].includes((/^[A-Za-z]+/.exec(code)?.[0] ?? '').toUpperCase());
const termName = (term) => (term ? `${term.season} ${term.academicYear}` : '');

// --- Building a new plan (103) or editing a draft (104-107) ----------------------------

function PlanBuilder({ planning, plan, studentId, testId, onSaved, onDeleted, onChangeExtraSemesters, leaveGuardRef }) {
  const toast = useToast();
  const { terms, hourLimits, remainingCourses, electives, extraSemesters, graduationSemester } = planning;
  const initialChoices = useMemo(() => choicesOf(plan), [plan]);
  // The bachelor project: where it is placed is the bachelor semester (usually semester 8)
  const project = planning.bachelorProject ?? { courseCode: 'BACH 800', done: false, suggestedTerm: null };
  const projectRemaining = remainingCourses.some((c) => c.courseCode === project.courseCode);
  // The plan term whose draft schedule already holds the project (added from the Overview, req 60):
  // the plan must place it there too ('' = not scheduled, or not one of the plan's terms)
  const scheduledName =
    projectRemaining && project.scheduledTerm && terms.some((t) => t.name === termName(project.scheduledTerm))
      ? termName(project.scheduledTerm)
      : '';
  // courseCode -> term name ('' = not assigned). A new plan starts with the project in the scheduled
  // term, else the suggested one; a saved plan that left it out picks up the scheduled term.
  const [choices, setChoices] = useState(() => {
    const start = scheduledName || (!plan && projectRemaining && project.suggestedTerm ? termName(project.suggestedTerm) : '');
    return start && !initialChoices[project.courseCode] ? { ...initialChoices, [project.courseCode]: start } : initialChoices;
  });
  // The choices the builder opened with: anything else is an unsaved change (also for a new plan)
  const [startChoices] = useState(choices);
  const [saving, setSaving] = useState(false);
  const [changingTerms, setChangingTerms] = useState(false);
  const jumpToNewSemester = useRef(false); // set by Add semester; the new terms arrive as props
  const [saveErrors, setSaveErrors] = useState([]);
  const alertsRef = useRef(null);
  const createdId = useRef(null); // a new plan's draft, made by a submit that then failed
  useEffect(() => {
    if (saveErrors.length) alertsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [saveErrors]);
  const [errorTitle, setErrorTitle] = useState('');
  // 'submit' | 'delete' | null: the confirm dialog that is open
  const [confirming, setConfirming] = useState(null);
  const termByName = useMemo(() => new Map(terms.map((t) => [t.name, t])), [terms]);
  // The bachelor semester ('' = the project is not placed yet)
  const bachelorName = choices[project.courseCode] || '';
  const savedBachelorName = termName(plan?.bachelorTerm);
  // The term on screen: the bachelor semester, else the first term
  const [selected, setSelected] = useState(() => bachelorName || terms[0]?.name);
  const [showAll, setShowAll] = useState(false);
  const [closedGroups, setClosedGroups] = useState({ core: true, huma: true });
  const termIndex = useMemo(() => new Map(terms.map((t, i) => [t.name, i])), [terms]);
  const byCode = useMemo(() => new Map(remainingCourses.map((c) => [c.courseCode, c])), [remainingCourses]);

  const assignments = Object.entries(choices)
    .filter(([, name]) => name && termByName.has(name))
    .map(([courseCode, name]) => {
      const { academicYear, season } = termByName.get(name);
      return { courseCode, academicYear, season };
    });
  const unchanged =
    Boolean(plan) &&
    sameChoices(choices, initialChoices) &&
    extraSemesters === (plan.extraSemesters ?? 0);

  // What is in the bachelor semester: core courses, humanities, and anything that is not allowed there
  const inBachelor = bachelorName
    ? assignments
        .filter((a) => termName(a) === bachelorName && a.courseCode !== project.courseCode)
        .map((a) => byCode.get(a.courseCode))
    : [];
  const bachelorHuma = inBachelor.filter((c) => isBachelorHuma(c.courseCode));
  const bachelorCore = inBachelor.filter((c) => !isBachelorHuma(c.courseCode) && c.courseType === 'core');
  const bachelorOther = inBachelor.filter((c) => !isBachelorHuma(c.courseCode) && c.courseType !== 'core');
  const bachelorBroken =
    bachelorHuma.length > BACHELOR_MAX.huma || bachelorCore.length > BACHELOR_MAX.core || bachelorOther.length > 0;

  // A prerequisite that is not a remaining course is passed or being taken now
  function prerequisiteIssues(course) {
    const name = choices[course.courseCode];
    if (!name) return [];
    return course.prerequisites
      .filter((p) => byCode.has(p.courseCode))
      .filter((p) => {
        const at = choices[p.courseCode];
        return !at || termIndex.get(at) >= termIndex.get(name);
      })
      .map((p) => `Needs ${p.courseCode} in an earlier term`);
  }

  const limits = hourLimits.map((limit) => ({
    ...limit,
    bachelor: Boolean(bachelorName) && limit.places.includes(bachelorName),
    bachelorCounts: { core: bachelorCore.length, huma: bachelorHuma.length, other: bachelorOther.length },
    assignedHours: sumHours(
      assignments
        .filter((a) => limit.places.includes(`${a.season} ${a.academicYear}`))
        .map((a) => byCode.get(a.courseCode))
    ),
  }));

  const required = remainingCourses.filter((c) => c.courseType !== 'elective');
  const electivePool = remainingCourses.filter((c) => c.courseType === 'elective');
  const electivesNeeded = Math.max(electives.required - electives.passed, 0);
  const electivesChosen = electivePool.filter((c) => choices[c.courseCode]).length;
  const unassignedRequired = required.filter((c) => !choices[c.courseCode]).length;
  const onTime = Object.values(choices).every((name) => !name || !termByName.get(name)?.afterGraduation);

  // The last semester (and the Summer after it) can be removed only if it was added and is empty
  const lastSemester = Math.max(...terms.map((t) => t.semester));
  const lastTerms = new Set(terms.filter((t) => t.semester === lastSemester).map((t) => t.name));
  const canRemoveSemester = extraSemesters > 0 && !Object.values(choices).some((name) => lastTerms.has(name));

  const bachelorOutOfSync = Boolean(scheduledName) && bachelorName !== scheduledName;
  const hasIssues =
    bachelorOutOfSync ||
    limits.some((l) => !l.bachelor && l.assignedHours > l.maxHours) ||
    bachelorBroken ||
    remainingCourses.some((c) => prerequisiteIssues(c).length > 0);

  function choose(courseCode, name) {
    setChoices((current) => ({ ...current, [courseCode]: name }));
    setSaveErrors([]);
  }

  async function changeSemesters(count) {
    jumpToNewSemester.current = count > extraSemesters;
    setChangingTerms(true);
    try {
      await onChangeExtraSemesters(count);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setChangingTerms(false);
    }
  }

  // After Add semester: open the first term of the semester just added
  useEffect(() => {
    if (!jumpToNewSemester.current) return;
    jumpToNewSemester.current = false;
    const last = Math.max(...terms.map((t) => t.semester));
    const first = terms.find((t) => t.semester === last);
    if (first) setSelected(first.name);
  }, [terms]);

  // Leaving the tab: unsaved changes are saved as the draft first (the page asks through
  // leaveGuardRef and shows a popup with the reason when the save fails)
  const hasUnsaved = plan ? !unchanged : !sameChoices(choices, startChoices) || extraSemesters !== 0;
  async function saveBeforeLeaving() {
    if (!hasUnsaved) return { ok: true };
    try {
      const id = plan?.id ?? createdId.current;
      if (id) await api.patch(`/graduation-plans/${id}`, { assignments, extraSemesters });
      else createdId.current = (await api.post('/graduation-plans', { studentId, assignments, extraSemesters })).graduationPlan.id;
      toast.success('Graduation plan saved as a draft');
      return { ok: true };
    } catch (err) {
      return { ok: false, message: err.message };
    }
  }
  useEffect(() => {
    if (!leaveGuardRef) return undefined;
    leaveGuardRef.current = saveBeforeLeaving; // the latest one, with the latest choices
    return () => {
      leaveGuardRef.current = null;
    };
  });

  // Runs one action; on failure shows the server's problems (it lists them separated by "; ")
  async function run(title, action) {
    setSaving(true);
    setSaveErrors([]);
    try {
      await action();
    } catch (err) {
      setErrorTitle(title);
      const PREFIX = 'The plan cannot be submitted: ';
      setSaveErrors(err.message.startsWith(PREFIX) ? err.message.slice(PREFIX.length).split('; ') : [err.message]);
    } finally {
      setSaving(false);
      setConfirming(null);
    }
  }

  const save = () =>
    run('The plan could not be saved:', async () => {
      const id = plan?.id ?? createdId.current;
      const data = id
        ? await api.patch(`/graduation-plans/${id}`, { assignments, extraSemesters })
        : await api.post('/graduation-plans', { studentId, assignments, extraSemesters });
      toast.success(plan ? 'Graduation plan updated' : 'Graduation plan saved as a private draft');
      onSaved(data.graduationPlan);
    });

  // Req 107: unsaved changes are saved first, then the plan is submitted
  const submit = () =>
    run('The plan could not be submitted:', async () => {
      // A new plan is saved as a draft first; if the submit then fails, the next try reuses that draft
      let id = plan?.id ?? createdId.current;
      if (!id) {
        id = (await api.post('/graduation-plans', { studentId, assignments, extraSemesters })).graduationPlan.id;
        createdId.current = id;
      } else if (!plan || !unchanged) {
        await api.patch(`/graduation-plans/${id}`, { assignments, extraSemesters });
      }
      const data = await api.post(`/graduation-plans/${id}/submit`);
      toast.success('Graduation plan submitted to the Coordinator');
      onSaved(data.graduationPlan);
    });

  // Req 105
  const remove = () =>
    run('The plan could not be deleted:', async () => {
      await api.del(`/graduation-plans/${plan.id}`);
      toast.success('Graduation plan deleted');
      await onDeleted();
    });

  // --- One term at a time: a stats row, the plan timeline (one term, arrows, every term on demand),
  // then the term's courses beside the requirements still to place -----------------------------
  const limitOf = (name) => limits.find((l) => l.places.includes(name));
  const codesIn = (name) => Object.keys(choices).filter((code) => choices[code] === name);
  const currentIndex = Math.max(0, terms.findIndex((t) => t.name === selected));
  const current = terms[currentIndex];
  const currentCodes = current ? codesIn(current.name) : [];
  const currentIsBachelor = Boolean(current) && current.name === bachelorName;
  const go = (step) => setSelected(terms[Math.min(terms.length - 1, Math.max(0, currentIndex + step))].name);

  // Why a course cannot go in the current term ('' = it can). Short labels: the courses are listed
  // grouped by them under the requirements ("Not offered in Summer", "Needs CSEN 401 first"...)
  function reasonFor(course) {
    if (!course.offeringSeasons.includes(termOf(current.season))) return `Not offered in ${termOf(current.season)}`;
    const missing = course.prerequisites.find((p) => {
      if (!byCode.has(p.courseCode)) return false; // passed or being taken now
      const at = choices[p.courseCode];
      return !at || termIndex.get(at) >= termIndex.get(current.name);
    });
    if (missing) return `Needs ${missing.courseCode} in an earlier term`;
    if (currentIsBachelor && course.courseCode !== project.courseCode) {
      if (isBachelorHuma(course.courseCode)) return bachelorHuma.length >= BACHELOR_MAX.huma ? `Bachelor semester has its ${BACHELOR_MAX.huma} humanities` : '';
      if (course.courseType !== 'core') return 'Not allowed in the bachelor semester';
      if (bachelorCore.length >= BACHELOR_MAX.core) return `Bachelor semester has its ${BACHELOR_MAX.core} core courses`;
    }
    return '';
  }
  // The courses that can't go in this term, grouped by reason: [[reason, [codes]]]
  const blockedByReason = (courses) => {
    const groups = new Map();
    for (const c of courses) {
      const reason = reasonFor(c);
      if (reason) groups.set(reason, [...(groups.get(reason) ?? []), c.courseCode]);
    }
    return [...groups];
  };

  const unplaced = remainingCourses.filter((c) => !choices[c.courseCode]);
  const unplacedRequired = unplaced.filter((c) => c.courseType !== 'elective');
  const typeLabel = (c) => (c.courseType === 'elective' ? 'elective' : isBachelorHuma(c.courseCode) || c.courseType !== 'core' ? 'humanities' : 'core');
  const groups = [
    { id: 'core', label: 'Core', courses: unplaced.filter((c) => typeLabel(c) === 'core') },
    { id: 'huma', label: 'Humanities', courses: unplaced.filter((c) => typeLabel(c) === 'humanities') },
    { id: 'elective', label: 'Electives', courses: unplaced.filter((c) => c.courseType === 'elective') },
  ];
  const electivesMore = Math.max(electivesNeeded - electivesChosen, 0);
  const groupStatus = (group) => {
    if (group.id === 'elective') return electivesMore ? `${electivesMore} more needed` : 'Complete';
    return group.courses.length ? `${group.courses.length} to place` : 'Complete';
  };

  // A term's load: hours against its limit (the bachelor term: no limit)
  function loadOf(term) {
    const hours = sumHours(codesIn(term.name).map((code) => byCode.get(code)));
    if (term.name === bachelorName) return { text: `${hours} h planned`, over: bachelorBroken };
    const limit = limitOf(term.name);
    if (!limit) return { text: `${hours} h`, over: false };
    return { text: `${limit.assignedHours} / ${limit.maxHours} h`, over: limit.assignedHours > limit.maxHours };
  }
  const currentHours = sumHours(currentCodes.map((code) => byCode.get(code)));
  const currentLimit = current && !currentIsBachelor ? limitOf(current.name) : null;
  const subtitle = current
    ? [
        currentIsBachelor ? 'Bachelor semester' : `Semester ${current.semester}`,
        currentLimit ? `${currentLimit.assignedHours} of ${currentLimit.maxHours} h${currentLimit.places.length > 1 ? ' (both summer rounds)' : ''}` : `${currentHours} h planned`,
        current.afterGraduation ? 'extra semester' : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
  const savedNote = plan
    ? `${plan.status === 'Rejected' ? 'Rejected: correct it and submit again' : 'Draft'} · saved ${new Date(plan.updatedAt).toLocaleString()}`
    : 'Not saved yet';

  return (
    <div className="gp" data-testid={`${testId}-builder`}>
      {/* Actions: the plan's state on the left, one main action on the right */}
      <div className="gp-top">
        <div className="gp-top-actions">
          <span className="text-footnote text-secondary">{savedNote}</span>
          {hasIssues && <span className="gp-issue">Fix the problems in red before saving</span>}
        </div>
        <div className="gp-top-actions">
          <span className={`gp-pill${onTime ? ' is-good' : ' is-bad'}`}>
            <span className="gp-dot" aria-hidden="true" />
            {onTime ? 'Graduating on time' : 'Not graduating on time'}
          </span>
          {plan && !unchanged && (
            <Button
              variant="plain"
              onClick={() => {
                setChoices(initialChoices);
                setSaveErrors([]);
                if (extraSemesters !== (plan.extraSemesters ?? 0)) changeSemesters(plan.extraSemesters ?? 0);
              }}
              disabled={saving}
            >
              Discard changes
            </Button>
          )}
          {plan && (
            <Button variant="destructive" icon="trash" onClick={() => setConfirming('delete')} disabled={saving}>
              Delete plan
            </Button>
          )}
          <Button onClick={save} loading={saving && !confirming} disabled={hasIssues || unchanged || saving || changingTerms}>
            Save draft
          </Button>
          <Button variant="success" onClick={() => setConfirming('submit')} disabled={hasIssues || saving || changingTerms}>
            Submit plan
          </Button>
        </div>
      </div>

      <DecisionNote plan={plan} testId={testId} />
      {/* Problems first: save / submit errors and bachelor warnings, right under the actions */}
      <div ref={alertsRef} className="gp-alerts">
        {saveErrors.length > 0 && (
          <Notice tone="danger" title={errorTitle}>
            <ul className="gp-errors">
              {saveErrors.map((message) => (
                <li key={message}><Bach>{message}</Bach></li>
              ))}
            </ul>
          </Notice>
        )}
        {bachelorOutOfSync && (
          <Notice tone="warning" title={<><strong>Bachelor</strong> project out of sync with the schedule</>}>
            {project.courseCode} is in the student&apos;s {scheduledName} draft schedule, so it must be placed in {scheduledName} here
            {bachelorName ? ` (not ${bachelorName})` : ''}.{' '}
            <Button variant="secondary" size="sm" onClick={() => choose(project.courseCode, scheduledName)}>
              Place in {scheduledName}
            </Button>
          </Notice>
        )}
        {projectRemaining && !bachelorName && !scheduledName && (
          <Notice tone="warning" title={<><strong>Bachelor</strong> project not placed</>}>
            Add {project.courseCode} to a Winter or Spring term{project.suggestedTerm ? `, usually ${termName(project.suggestedTerm)}` : ''}. That
            term becomes the <strong>bachelor</strong> semester.
          </Notice>
        )}
        {bachelorOther.length > 0 && (
          <Notice tone="warning">Only core courses and humanities fit in the <strong>bachelor</strong> semester: move {bachelorOther.map((c) => c.courseCode).join(', ')}.</Notice>
        )}
        {plan?.bachelorEligibility && !plan.bachelorEligibility.eligible && bachelorName === savedBachelorName && (
          <EligibilityNotice
            eligibility={plan.bachelorEligibility}
            bachelorName={bachelorName}
            choices={choices}
          />
        )}
      </div>

      {/* Three numbers worth knowing at a glance */}
      <dl className="gp-stats">
        <div className="gp-stat">
          <span className="gp-stat-icon is-accent" aria-hidden="true">
            <Icon name="terms" size={20} />
          </span>
          <div>
            <dt>Reviewing</dt>
            <dd>Semester {current?.semester ?? '—'}</dd>
          </div>
        </div>
        <div className="gp-stat">
          <span className="gp-stat-icon is-warm" aria-hidden="true">
            <Icon name="courses" size={20} />
          </span>
          <div>
            <dt>This semester</dt>
            <dd>{currentHours} planned credit hours</dd>
          </div>
        </div>
        <div className="gp-stat">
          <span className="gp-stat-icon" aria-hidden="true">
            <Icon name="clock" size={20} />
          </span>
          <div>
            <dt>Electives</dt>
            <dd>
              {electives.passed + electivesChosen} of {electives.required} chosen
            </dd>
          </div>
        </div>
        <div className="gp-stat">
          <span className={`gp-stat-icon${unplacedRequired.length ? ' is-warm' : ' is-good'}`} aria-hidden="true">
            <Icon name={unplacedRequired.length ? 'alert' : 'check'} size={20} />
          </span>
          <div>
            <dt>Left to place</dt>
            <dd>
              {unplacedRequired.length
                ? `${unplacedRequired.length} course${unplacedRequired.length === 1 ? '' : 's'}`
                : 'All placed'}
            </dd>
          </div>
        </div>
      </dl>

      {/* The plan timeline: the term being edited, arrows, and every term when wanted */}
      {current && (
        <section className="gp-timeline" aria-label="Plan timeline">
          <div className="gp-timeline-head">
            <div>
              <p className="gp-eyebrow">Plan timeline</p>
              <h3 className="gp-term-title">{current.name}</h3>
            </div>
            <div className="gp-arrows">
              <Button iconOnly icon="chevron-left" label="Previous term" onClick={() => go(-1)} disabled={currentIndex === 0} />
              <Button iconOnly icon="chevron-right" label="Next term" onClick={() => go(1)} disabled={currentIndex === terms.length - 1} />
            </div>
          </div>
          <div className="gp-timeline-sub">
            <span className="text-secondary"><Bach>{subtitle}</Bach></span>
            <button type="button" className="gp-link" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
              {showAll ? 'Hide term overview' : 'View all terms'}
              <Icon name={showAll ? 'chevron-up' : 'chevron-down'} size={16} />
            </button>
          </div>
          {showAll && (
            <div className="gp-terms">
              {terms.map((term) => {
                const load = loadOf(term);
                const on = term.name === current.name;
                return (
                  <button
                    key={term.name}
                    type="button"
                    className={`gp-term${on ? ' is-on' : ''}${load.over ? ' is-over' : ''}${term.afterGraduation ? ' is-late' : ''}`}
                    aria-pressed={on}
                    onClick={() => setSelected(term.name)}
                  >
                    <span className="gp-term-text">
                      <strong>{term.name}</strong>
                      <span>
                        Semester {term.semester}
                        {term.name === bachelorName && <> · <strong>Bachelor</strong></>}
                        {term.afterGraduation ? ' · Extra semester' : ''}
                      </span>
                    </span>
                    <span className="gp-term-load">{load.text}</span>
                  </button>
                );
              })}
              {/* Add a semester when the courses do not fit by semester 10 (the student then graduates late) */}
              <div className="gp-term gp-term-add">
                <Button variant="plain" icon="plus" onClick={() => changeSemesters(extraSemesters + 1)} loading={changingTerms} disabled={saving}>
                  Add semester
                </Button>
                {extraSemesters > 0 && (
                  <Button
                    variant="plain"
                    size="sm"
                    onClick={() => changeSemesters(extraSemesters - 1)}
                    disabled={!canRemoveSemester || changingTerms || saving}
                    title={!canRemoveSemester ? 'Empty the last semester first' : undefined}
                  >
                    Remove last semester
                  </Button>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {current && (
        <div className="gp-panels">
          {/* The term's courses */}
          <section className="gp-card" aria-labelledby={`${testId}-term-courses`}>
            <header className="gp-card-head">
              <div>
                <p className="gp-eyebrow">Semester {current.semester}</p>
                <h3 id={`${testId}-term-courses`}>Courses in this term</h3>
              </div>
              <span className="gp-count">
                {currentCodes.length} course{currentCodes.length === 1 ? '' : 's'}
              </span>
            </header>
            {currentIsBachelor && (
              <p className="gp-callout">
                <strong>Bachelor semester.</strong> Besides {project.courseCode}: up to {BACHELOR_MAX.core} core and{' '}
                {BACHELOR_MAX.huma} humanities courses; no hour limit (extra hours).
              </p>
            )}
            {current.afterGraduation && currentCodes.length > 0 && (
              <p className="gp-callout is-warning">A course in this term means the student does not graduate on time.</p>
            )}
            {currentCodes.length ? (
              <ul className="gp-courses">
                {currentCodes.map((code) => {
                  const course = byCode.get(code);
                  const issues = prerequisiteIssues(course);
                  return (
                    <li key={code}>
                      <span className="gp-code">{code}</span>
                      <span className="gp-name">
                        <Bach>{course.courseName}</Bach>
                        {issues.map((issue) => (
                          <span key={issue} className="gp-issue">
                            {issue}
                          </span>
                        ))}
                      </span>
                      <span className="gp-tag">{typeLabel(course)}</span>
                      <span className="gp-hours">{course.creditHours} h</span>
                      <Button variant="plain" iconOnly icon="trash" label={`Remove ${code} from ${current.name}`} onClick={() => choose(code, '')} />
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="gp-empty">No courses in this term yet. Add them from the requirements.</p>
            )}
            <footer className={`gp-card-foot${loadOf(current).over ? ' is-over' : ''}`}>
              <span>Planned credit hours{currentLimit ? ` (limit ${currentLimit.maxHours})` : ''}</span>
              <strong>{currentHours} h</strong>
            </footer>
          </section>

          {/* What is still to place, with the courses that fit this term */}
          <section className="gp-card" aria-labelledby={`${testId}-requirements`}>
            <header className="gp-card-head">
              <div>
                <p className="gp-eyebrow">Degree progress</p>
                <h3 id={`${testId}-requirements`}>Requirements</h3>
              </div>
              <span className="text-footnote text-secondary">Available for {current.name}</span>
            </header>
            <div className="gp-groups">
              {groups.map((group) => {
                const open = !closedGroups[group.id];
                const available = group.courses.filter((c) => !reasonFor(c));
                const hidden = group.courses.length - available.length;
                const done = groupStatus(group) === 'Complete';
                return (
                  <div key={group.id} className="gp-group">
                    <button
                      type="button"
                      className={`gp-group-head${open ? ' is-open' : ''}`}
                      aria-expanded={open}
                      onClick={() => setClosedGroups((c) => ({ ...c, [group.id]: open }))}
                    >
                      <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} />
                      <span className="gp-group-name">{group.label}</span>
                      <span className={`gp-group-status${done ? ' is-done' : ''}`}>{groupStatus(group)}</span>
                    </button>
                    {open && (
                      <div className="gp-group-body">
                        {available.map((course) => (
                          <div key={course.courseCode} className="gp-option">
                            <span>
                              <strong>{course.courseCode}</strong>
                              <span className="gp-option-sub">
                                <Bach>{course.courseName}</Bach> · {course.creditHours} h
                              </span>
                            </span>
                            <Button size="sm" icon="plus" onClick={() => choose(course.courseCode, current.name)} aria-label={`Add ${course.courseCode} to ${current.name}`}>
                              Add
                            </Button>
                          </div>
                        ))}
                        {group.courses.length === 0 && <p className="gp-empty">Nothing left to place.</p>}
                        {hidden > 0 && (
                          <div className="gp-blocked">
                            <p className="gp-blocked-title">
                              {hidden} can&apos;t go in {current.name}
                            </p>
                            <dl className="gp-reasons">
                              {blockedByReason(group.courses).map(([reason, codes]) => (
                                <div key={reason}>
                                  <dt><Bach>{reason}</Bach></dt>
                                  <dd><CodeChips items={codes.map((code) => ({ code }))} max={4} /></dd>
                                </div>
                              ))}
                            </dl>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="gp-help">
              <Icon name="info" size={16} />
              Courses outside their offering term or missing prerequisites are unavailable.
            </p>
          </section>
        </div>
      )}

      <ConfirmDialog
        open={confirming === 'submit'}
        title="Submit graduation plan?"
        message={
          (unchanged ? '' : 'Your unsaved changes will be saved first. ') +
          'Once submitted, the plan becomes read-only and goes to the Coordinator for a decision.'
        }
        confirmLabel="Submit plan"
        loading={saving}
        onConfirm={submit}
        onCancel={() => setConfirming(null)}
      />
      <ConfirmDialog
        open={confirming === 'delete'}
        title="Delete graduation plan?"
        message="This draft will be permanently deleted. This cannot be undone."
        confirmLabel="Delete plan"
        destructive
        loading={saving}
        onConfirm={remove}
        onCancel={() => setConfirming(null)}
      />
    </div>
  );
}

// The read-only plan (reqs 110, 113, 114): the coordinator's review page, other Advisors, and the
// student's own page. The same look as the builder: the plan's state, four numbers, then one card
// per term. "Still to assign" only shows when something is unassigned.
const STATUS_TONE = { Draft: 'neutral', Submitted: 'warning', Accepted: 'good', Rejected: 'bad' };
const typeName = (type) => (type === 'huma' ? 'humanities' : type);

export function PlanView({ plan, testId }) {
  const used = plan.terms.filter((term) => term.courses.length > 0);
  const totalHours = used.reduce((sum, term) => sum + term.creditHours, 0);
  const lastSemester = used.length ? Math.max(...used.map((term) => term.semester ?? 0)) : null;
  const electivesDone = plan.electives.passed + plan.electives.assigned;
  const meta = [
    `Created by ${plan.createdBy.fullName}`,
    plan.submittedAt && `submitted ${new Date(plan.submittedAt).toLocaleString()}${plan.submittedBy ? ` by ${plan.submittedBy.fullName}` : ''}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="gp" data-testid={`${testId}-view`}>
      <div className="gp-top">
        <div className="gp-top-actions">
          <span className={`gp-pill is-${STATUS_TONE[plan.status] ?? 'neutral'}`} data-testid={`${testId}-status`}>
            <span className="gp-dot" aria-hidden="true" />
            {plan.status}
          </span>
          <span className={`gp-pill${plan.graduatesOnTime ? ' is-good' : ' is-bad'}`} data-testid={`${testId}-on-time`}>
            <span className="gp-dot" aria-hidden="true" />
            {plan.graduatesOnTime ? 'Graduating on time' : 'Not graduating on time'}
          </span>
        </div>
        <span className="text-footnote text-secondary">{meta}</span>
      </div>

      <DecisionNote plan={plan} testId={testId} />
      {plan.status === 'Accepted' && <LivingPlanLink studentId={plan.student.studentId} testId={`${testId}-living`} />}
      {plan.status === 'Submitted' && (
        <Notice tone="warning">Awaiting the Coordinator&apos;s decision. The plan is read-only until then.</Notice>
      )}
      {plan.unassignedCourses.length > 0 && (
        <Notice tone="warning" title="Still to assign">
          <span data-testid={`${testId}-unassigned`}>
            <Bach>{plan.unassignedCourses.map((c) => `${c.courseCode} ${c.courseName}`).join(', ')}</Bach>
          </span>
        </Notice>
      )}

      <dl className="gp-stats">
        <div className="gp-stat">
          <span className="gp-stat-icon is-accent" aria-hidden="true">
            <Icon name="terms" size={20} />
          </span>
          <div>
            <dt>Terms</dt>
            <dd>
              {used.length} term{used.length === 1 ? '' : 's'}
              {lastSemester ? ` · ends semester ${lastSemester}` : ''}
            </dd>
          </div>
        </div>
        <div className="gp-stat">
          <span className="gp-stat-icon is-warm" aria-hidden="true">
            <Icon name="courses" size={20} />
          </span>
          <div>
            <dt>Credit hours</dt>
            <dd>{totalHours} planned</dd>
          </div>
        </div>
        <div className="gp-stat">
          <span className={`gp-stat-icon${plan.electives.stillNeeded ? ' is-warm' : ' is-good'}`} aria-hidden="true">
            <Icon name="clock" size={20} />
          </span>
          <div>
            <dt>Electives</dt>
            <dd data-testid={`${testId}-electives-summary`}>
              {plan.electives.stillNeeded ? `${electivesDone} of ${electivesDone + plan.electives.stillNeeded}` : `${electivesDone} · requirement met`}
            </dd>
          </div>
        </div>
        <div className="gp-stat">
          <span className={`gp-stat-icon${plan.bachelorDone || plan.bachelorTerm ? ' is-good' : ' is-warm'}`} aria-hidden="true">
            <Icon name={plan.bachelorDone || plan.bachelorTerm ? 'check' : 'alert'} size={20} />
          </span>
          <div>
            <dt><strong>Bachelor</strong> project</dt>
            <dd data-testid={`${testId}-bachelor-summary`}>
              {plan.bachelorDone ? 'Done' : plan.bachelorTerm ? plan.bachelorTerm.name : 'Not placed'}
            </dd>
          </div>
        </div>
      </dl>

      {/* One collapsible section per term, stacked; all open at first */}
      <div className="gp-plan-stack">
        {used.map((term) => (
          <details key={term.name} className={`gp-card gp-fold${term.isBachelor ? ' is-bachelor' : ''}`} data-testid={`${testId}-term`} open>
            <summary className="gp-card-head">
              <Icon name="chevron-down" size={18} className="gp-fold-icon" />
              <div className="gp-fold-title">
                <p className="gp-eyebrow">
                  Semester {term.semester ?? '—'}
                  {term.afterGraduation ? ' · Extra semester' : ''}
                </p>
                <h3>{term.name}</h3>
              </div>
              <span className="gp-term-tags">
                {term.isBachelor && <span className="gp-count is-accent"><strong>Bachelor</strong></span>}
                <span className="gp-count">
                  {term.courses.length} course{term.courses.length === 1 ? '' : 's'}
                </span>
                <span className="gp-count">{term.creditHours} h</span>
              </span>
            </summary>
            <ul className="gp-courses is-read-only">
              {term.courses.map((c) => (
                <li key={c.courseCode}>
                  <span className="gp-code">{c.courseCode}</span>
                  <span className="gp-name"><Bach>{c.courseName}</Bach></span>
                  <span className="gp-tag">{typeName(c.courseType)}</span>
                  <span className="gp-hours">{c.creditHours} h</span>
                </li>
              ))}
            </ul>
          </details>
        ))}
      </div>
    </div>
  );
}

// While the plan loads: the screen's shape in grey (header, figures, terms, the two cards), so the
// page fills in place instead of jumping from a spinner to the full layout
function PlanSkeleton() {
  return (
    <div className="gp-skeleton" role="status" aria-label="Loading graduation plan">
      <div className="gp-skeleton-top">
        <span className="gp-skeleton-lines">
          <Skeleton width="7rem" height="0.75rem" />
          <Skeleton width="14rem" height="1.25rem" />
        </span>
        <Skeleton width="8rem" height="2.25rem" radius="var(--radius-md)" />
      </div>
      <div className="gp-skeleton-stats">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="gp-skeleton-box">
            <Skeleton width="2.25rem" height="2.25rem" radius="var(--radius-md)" />
            <span className="gp-skeleton-lines">
              <Skeleton width="3rem" height="1.1rem" />
              <Skeleton width="70%" height="0.7rem" />
            </span>
          </div>
        ))}
      </div>
      <div className="gp-skeleton-terms">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} width="100%" height="3rem" radius="var(--radius-md)" />
        ))}
      </div>
      <div className="gp-skeleton-cards">
        {[0, 1].map((i) => (
          <div key={i} className="gp-skeleton-box gp-skeleton-card">
            <Skeleton width="40%" height="0.9rem" />
            <Skeleton width="85%" />
            <Skeleton width="70%" />
            <Skeleton width="78%" />
          </div>
        ))}
      </div>
    </div>
  );
}
