// Reqs 103-107: the student's assigned Advisor builds their graduation plan: every remaining course
// assigned to a term from the next one until semester 10 (a Summer after each Spring), adding
// semesters when the courses do not fit by then (the student then does not graduate on time).
// The plan is kept as a private draft, can be deleted, and is submitted when finished (then it is
// read-only). A tab on the advising details page. The checks shown here are hints while choosing;
// the server re-checks everything.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api.js';
import { Button, ConfirmDialog, DataTable, Icon, Notice, Spinner, StatusBadge, useToast } from '../../components/ui';
import './graduationPlans.css';

// "Summer Round 1" -> "Summer": the catalogue's offering seasons are Winter, Spring and Summer
const termOf = (season) => (season.startsWith('Summer') ? 'Summer' : season);
const sumHours = (courses) => courses.reduce((sum, c) => sum + c.creditHours, 0);
export const PLAN_TONES = { Draft: 'neutral', Submitted: 'warning', Accepted: 'success', Rejected: 'danger' };
// A draft or a plan the Coordinator rejected can still be changed by the Advisor (104, 113)
const isEditable = (plan) => plan.status === 'Draft' || plan.status === 'Rejected';

// Req 113: the Coordinator's response note on an accepted or rejected plan
function DecisionNote({ plan, testId }) {
  if (!plan?.decision) return null;
  const { decidedBy, decidedAt, responseNote } = plan.decision;
  return (
    <div className={`notice ${plan.status === 'Rejected' ? 'notice-danger' : 'notice-success'}`} data-testid={`${testId}-decision`}>
      <p className="gplan-errors-title">
        {plan.status} by {decidedBy?.fullName ?? 'the Coordinator'} · {new Date(decidedAt).toLocaleString()}
      </p>
      <p className="gplan-decision-note">{responseNote}</p>
    </div>
  );
}

export function GraduationPlanTab({ studentId, testId = 'graduation-plan' }) {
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
  if (!planning) return <Spinner label="Loading graduation plan" />;

  // Only the student's assigned Advisor works on the plan; a draft stays private to them
  if (!planning.assignedToYou) {
    return (
      <p className="notice" data-testid={`${testId}-not-assigned`}>
        {planning.assignedAdvisor
          ? `Only ${planning.assignedAdvisor.fullName}, this student's assigned Advisor, can create and edit their graduation plan.`
          : 'This student has no assigned Advisor, so no graduation plan can be created yet.'}
        {planning.hasPlan ? ' A plan already exists; it is visible to you only once it is submitted.' : ''}
      </p>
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

function PlanBuilder({ planning, plan, studentId, testId, onSaved, onDeleted, onChangeExtraSemesters }) {
  const toast = useToast();
  const { terms, hourLimits, remainingCourses, electives, extraSemesters, graduationSemester } = planning;
  const initialChoices = useMemo(() => choicesOf(plan), [plan]);
  // The bachelor project: where it is placed is the bachelor semester (usually semester 8)
  const project = planning.bachelorProject ?? { courseCode: 'BACH 800', done: false, suggestedTerm: null };
  const projectRemaining = remainingCourses.some((c) => c.courseCode === project.courseCode);
  // courseCode -> term name ('' = not assigned). A new plan starts with the project in the suggested term.
  const [choices, setChoices] = useState(() =>
    !plan && projectRemaining && project.suggestedTerm
      ? { ...initialChoices, [project.courseCode]: termName(project.suggestedTerm) }
      : initialChoices
  );
  const [saving, setSaving] = useState(false);
  const [changingTerms, setChangingTerms] = useState(false);
  const [saveErrors, setSaveErrors] = useState([]);
  const [errorTitle, setErrorTitle] = useState('');
  // 'submit' | 'delete' | null: the confirm dialog that is open
  const [confirming, setConfirming] = useState(null);
  const termByName = useMemo(() => new Map(terms.map((t) => [t.name, t])), [terms]);
  // The bachelor semester ('' = the project is not placed yet)
  const bachelorName = choices[project.courseCode] || '';
  const savedBachelorName = termName(plan?.bachelorTerm);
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

  const hasIssues =
    limits.some((l) => !l.bachelor && l.assignedHours > l.maxHours) ||
    bachelorBroken ||
    remainingCourses.some((c) => prerequisiteIssues(c).length > 0);

  function choose(courseCode, name) {
    setChoices((current) => ({ ...current, [courseCode]: name }));
    setSaveErrors([]);
  }

  async function changeSemesters(count) {
    setChangingTerms(true);
    try {
      await onChangeExtraSemesters(count);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setChangingTerms(false);
    }
  }

  // Runs one action; on failure shows the server's problems (it lists them separated by "; ")
  async function run(title, action) {
    setSaving(true);
    setSaveErrors([]);
    try {
      await action();
    } catch (err) {
      setErrorTitle(title);
      setSaveErrors(err.message.replace(/^The plan cannot be submitted: /, '').split('; '));
    } finally {
      setSaving(false);
      setConfirming(null);
    }
  }

  const save = () =>
    run('The plan could not be saved:', async () => {
      const data = plan
        ? await api.patch(`/graduation-plans/${plan.id}`, { assignments, extraSemesters })
        : await api.post('/graduation-plans', { studentId, assignments, extraSemesters });
      toast.success(plan ? 'Graduation plan updated' : 'Graduation plan saved as a private draft');
      onSaved(data.graduationPlan);
    });

  // Req 107: unsaved changes are saved first, then the plan is submitted
  const submit = () =>
    run('The plan could not be submitted:', async () => {
      if (!unchanged) await api.patch(`/graduation-plans/${plan.id}`, { assignments, extraSemesters });
      const data = await api.post(`/graduation-plans/${plan.id}/submit`);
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

  const columns = (selectLabel) => [
    { key: 'courseCode', header: 'Code' },
    { key: 'courseName', header: 'Course' },
    { key: 'creditHours', header: 'Hours', align: 'end' },
    { key: 'offeringSeasons', header: 'Offered', render: (c) => c.offeringSeasons.join(', ') || '—' },
    {
      key: 'prerequisites',
      header: 'Prerequisites',
      render: (c) => c.prerequisites.map((p) => p.courseCode).join(', ') || '—',
    },
    {
      key: 'term',
      header: 'Term',
      render: (course) => (
        <TermSelect
          course={course}
          terms={terms}
          bachelorName={bachelorName}
          value={choices[course.courseCode] ?? ''}
          emptyLabel={selectLabel}
          issues={prerequisiteIssues(course)}
          onChange={(name) => choose(course.courseCode, name)}
          testId={`${testId}-term-${course.courseCode}`}
        />
      ),
    },
  ];

  return (
    <div className="gplan" data-testid={`${testId}-builder`}>
      <div className="gplan-head">
        {plan && <StatusBadge status={plan.status} tone={PLAN_TONES[plan.status]} testId={`${testId}-status`} />}
        <StatusBadge
          status={onTime ? 'Graduating on time' : 'Not graduating on time'}
          tone={onTime ? 'success' : 'danger'}
          testId={`${testId}-on-time`}
        />
        {plan && (
          <span className="muted">
            {plan.status === 'Rejected'
              ? 'Rejected by the Coordinator: correct it and submit it again'
              : 'Private draft'}{' '}
            · last saved {new Date(plan.updatedAt).toLocaleString()}
          </span>
        )}
      </div>
      <DecisionNote plan={plan} testId={testId} />
      <p className="muted gplan-intro">
        Assign every remaining course to a term until semester {graduationSemester}. Each course can only go in a
        season it is offered in, after its prerequisites, and each term must stay within its credit-hour limit. If
        the courses do not fit, add semesters: a course placed after semester {graduationSemester} means the student
        does not graduate on time. An unfinished plan is saved as a private draft that only you can see.
      </p>

      <HourLimits limits={limits} graduationSemester={graduationSemester} testId={testId} />

      <section className="gplan-bachelor" aria-labelledby={`${testId}-bachelor`}>
        <div className="gplan-bachelor-head">
          <h3 id={`${testId}-bachelor`}>Bachelor semester</h3>
          <p className="muted">
            The term the Bachelor Project is placed in, usually semester 8. Besides the project the student may take at most {BACHELOR_MAX.core} core courses and{' '}
            {BACHELOR_MAX.huma} humanities (German, Seminar, Introduction to Management, Project Management). That term has
            no hour limit: its courses are extra hours and go through the extra-hours approval and payment.
          </p>
        </div>
        <div className="gplan-bachelor-status" data-testid={`${testId}-bachelor-term`}>
          {!projectRemaining ? (
            <StatusBadge status="Bachelor project done" tone="success" />
          ) : bachelorName ? (
            <>
              <StatusBadge status={`${bachelorName} · semester ${termByName.get(bachelorName)?.semester ?? '—'}`} tone="accent" />
              <span className="muted">Set by where {project.courseCode} is placed below.</span>
            </>
          ) : (
            <>
              <StatusBadge status="Not placed yet" tone="warning" />
              <span className="muted">
                Place {project.courseCode} (Bachelor Project) in a Winter or Spring term below
                {project.suggestedTerm ? `, usually ${termName(project.suggestedTerm)}` : ''}.
              </span>
            </>
          )}
        </div>
        {bachelorOther.length > 0 && (
          <p className="gplan-issue">
            Only core courses and humanities can go in the bachelor semester: move {bachelorOther.map((c) => c.courseCode).join(', ')}.
          </p>
        )}
        {plan?.bachelorEligibility && !plan.bachelorEligibility.eligible && bachelorName === savedBachelorName && (
          <p className="gplan-issue" data-testid={`${testId}-bachelor-eligibility`}>
            Not bachelor-eligible by then. Pass or place before it:{' '}
            {[...plan.bachelorEligibility.missingEnglish, ...plan.bachelorEligibility.incompleteCourses].join(', ') ||
              'at most 2 failed semester 1-6 courses may be left'}
            .
          </p>
        )}
      </section>

      <div className="gplan-semesters">
        <span className="muted" data-testid={`${testId}-extra-count`}>
          {extraSemesters
            ? `${extraSemesters} semester${extraSemesters === 1 ? '' : 's'} added after semester ${graduationSemester}`
            : `The plan ends at semester ${graduationSemester}`}
        </span>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => changeSemesters(extraSemesters - 1)}
          disabled={!canRemoveSemester || changingTerms || saving}
          title={extraSemesters > 0 && !canRemoveSemester ? 'Empty the last semester first' : undefined}
          testId={`${testId}-remove-semester`}
        >
          Remove last semester
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => changeSemesters(extraSemesters + 1)}
          loading={changingTerms}
          disabled={saving}
          testId={`${testId}-add-semester`}
        >
          Add semester
        </Button>
      </div>

      <section className="gplan-section">
        <h3>
          Remaining courses{' '}
          <span className="muted gplan-count" data-testid={`${testId}-unassigned-count`}>
            {unassignedRequired} of {required.length} not assigned
          </span>
        </h3>
        <DataTable
          columns={columns('Not assigned')}
          rows={required}
          rowKey={(r) => r.courseCode}
          empty={{ icon: 'info', title: 'No remaining core or humanities courses' }}
          label="Remaining courses"
          testId={`${testId}-courses`}
        />
      </section>

      <section className="gplan-section">
        <h3>
          Electives{' '}
          <span className="muted gplan-count" data-testid={`${testId}-electives-count`}>
            {electivesChosen} chosen · at least {electivesNeeded} needed ({electives.passed} of {electives.required}{' '}
            already passed)
          </span>
        </h3>
        <DataTable
          columns={columns('Not taking')}
          rows={electivePool}
          rowKey={(r) => r.courseCode}
          empty={{ icon: 'info', title: 'No electives left to choose from' }}
          label="Electives"
          testId={`${testId}-electives`}
        />
      </section>

      {saveErrors.length > 0 && (
        <div role="alert" className="notice notice-danger" data-testid={`${testId}-save-error`}>
          <p className="gplan-errors-title">{errorTitle}</p>
          <ul className="gplan-errors">
            {saveErrors.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="gplan-actions">
        {plan && (
          <Button
            variant="destructive"
            onClick={() => setConfirming('delete')}
            disabled={saving}
            testId={`${testId}-delete`}
            className="gplan-delete"
          >
            Delete plan
          </Button>
        )}
        {hasIssues && (
          <span className="gplan-hint" data-testid={`${testId}-issues`}>
            Fix the highlighted problems before saving.
          </span>
        )}
        {plan && (
          <Button
            variant="secondary"
            onClick={() => {
              setChoices(initialChoices);
              setSaveErrors([]);
              if (extraSemesters !== (plan.extraSemesters ?? 0)) changeSemesters(plan.extraSemesters ?? 0);
            }}
            disabled={unchanged || saving}
            testId={`${testId}-discard`}
          >
            Discard changes
          </Button>
        )}
        <Button
          variant={plan ? 'secondary' : 'primary'}
          onClick={save}
          loading={saving && !confirming}
          disabled={hasIssues || unchanged || saving || changingTerms}
          testId={plan ? `${testId}-save` : `${testId}-create`}
        >
          {plan ? 'Save changes' : 'Create plan'}
        </Button>
        {plan && (
          <Button
            variant="success"
            onClick={() => setConfirming('submit')}
            disabled={hasIssues || saving || changingTerms}
            testId={`${testId}-submit`}
          >
            Submit plan
          </Button>
        )}
      </div>
      {plan && (
        <p className="muted gplan-note">
          Submitting needs every remaining course assigned and at least {electives.required} electives in total
          {unassignedRequired > 0 ? ` (${unassignedRequired} course${unassignedRequired === 1 ? '' : 's'} not assigned yet)` : ''}
          . A single failed course may be left out only with an approved exit exam.
        </p>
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
        testId={`${testId}-confirm-submit`}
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
        testId={`${testId}-confirm-delete`}
      />
    </div>
  );
}

function TermSelect({ course, terms, bachelorName, value, emptyLabel, issues, onChange, testId }) {
  const allowed = terms.filter((t) => course.offeringSeasons.includes(termOf(t.season)));
  return (
    <div className="gplan-select">
      <span className="select">
      <select
        className={`input${issues.length ? ' is-invalid' : ''}`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={`Term for ${course.courseCode}`}
        aria-invalid={issues.length ? true : undefined}
        data-testid={testId}
        disabled={!allowed.length}
      >
        <option value="">{allowed.length ? emptyLabel : 'Not offered in the plan terms'}</option>
        {allowed.map((t) => (
          <option key={t.name} value={t.name}>
            {t.name} · semester {t.semester}
            {t.name === bachelorName ? ' · bachelor' : ''}
            {t.afterGraduation ? ' (after graduation)' : ''}
          </option>
        ))}
      </select>
      <Icon name="chevron-down" size={16} className="select-chevron" />
      </span>
      {issues.map((issue) => (
        <span key={issue} className="gplan-issue">
          {issue}
        </span>
      ))}
    </div>
  );
}

function HourLimits({ limits, graduationSemester, testId }) {
  return (
    <ul className="gplan-limits" data-testid={`${testId}-limits`}>
      {limits.map((limit) => {
        if (limit.bachelor) {
          const counts = limit.bachelorCounts;
          const broken = counts.core > BACHELOR_MAX.core || counts.huma > BACHELOR_MAX.huma || counts.other > 0;
          return (
            <li key={limit.name} className={`gplan-limit is-bachelor${broken ? ' is-over' : ''}`} data-testid={`${testId}-limit`}>
              <span className="gplan-limit-name">{limit.name}</span>
              <span className="gplan-limit-hours">Bachelor semester</span>
              <span className="muted gplan-limit-detail">
                Core {counts.core} / {BACHELOR_MAX.core} · Humanities {counts.huma} / {BACHELOR_MAX.huma} · no hour limit
              </span>
            </li>
          );
        }
        const over = limit.assignedHours > limit.maxHours;
        const late = limit.semester > graduationSemester;
        return (
          <li
            key={limit.name}
            className={`gplan-limit ${over ? 'is-over' : ''} ${late ? 'is-late' : ''}`}
            data-testid={`${testId}-limit`}
          >
            <span className="gplan-limit-name">{limit.name}</span>
            <span className="gplan-limit-hours">
              {limit.assignedHours} / {limit.maxHours} hours
            </span>
            <span className="muted gplan-limit-detail">
              {limit.places.length > 1 ? `After semester ${limit.semester} · both rounds together` : `Semester ${limit.semester}`}
              {late ? ' · after graduation' : ''}
              {limit.approvedExtraHours > 0 ? ` · ${limit.approvedExtraHours} extra hours approved` : ''}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

// --- A submitted or accepted plan (read-only) -----------------------------------------

export function PlanView({ plan, testId }) {
  const used = plan.terms.filter((term) => term.courses.length > 0);
  const empty = plan.terms.filter((term) => term.courses.length === 0);
  return (
    <div className="gplan" data-testid={`${testId}-view`}>
      <div className="gplan-head">
        <StatusBadge status={plan.status} tone={PLAN_TONES[plan.status]} testId={`${testId}-status`} />
        <StatusBadge
          status={plan.graduatesOnTime ? 'Graduating on time' : 'Not graduating on time'}
          tone={plan.graduatesOnTime ? 'success' : 'danger'}
          testId={`${testId}-on-time`}
        />
        <span className="muted">
          Created by {plan.createdBy.fullName}
          {plan.submittedAt
            ? ` · submitted ${new Date(plan.submittedAt).toLocaleString()}${
                plan.submittedBy ? ` by ${plan.submittedBy.fullName}` : ''
              }`
            : ''}
        </span>
      </div>
      <DecisionNote plan={plan} testId={testId} />
      <p className="muted gplan-note" data-testid={`${testId}-bachelor-summary`}>
        {plan.bachelorDone
          ? 'Bachelor project already done.'
          : plan.bachelorTerm
            ? `Bachelor semester: ${plan.bachelorTerm.name} (semester ${plan.bachelorTerm.semester ?? '—'}) · ${plan.bachelorTerm.coreCourses} core, ${plan.bachelorTerm.humaCourses} humanities`
            : 'The bachelor project is not placed yet.'}
      </p>
      {plan.status === 'Submitted' && (
        <Notice tone="warning">Submitted and awaiting the Coordinator&apos;s decision. The plan is read-only until then.</Notice>
      )}

      {used.map((term) => (
        <section key={term.name} className="gplan-section">
          <h3>
            {term.name} {term.isBachelor && <StatusBadge status="Bachelor semester" tone="accent" />}{' '}
            <span className="muted gplan-count">
              semester {term.semester ?? '—'}
              {term.afterGraduation ? ' (after graduation)' : ''} · {term.creditHours} hours
            </span>
          </h3>
          <DataTable
            columns={[
              { key: 'courseCode', header: 'Code' },
              { key: 'courseName', header: 'Course' },
              { key: 'courseType', header: 'Type' },
              { key: 'creditHours', header: 'Hours', align: 'end' },
            ]}
            rows={term.courses}
            rowKey={(r) => r.courseCode}
            empty={{ icon: 'info', title: 'No courses in this term' }}
            label={term.name}
            testId={`${testId}-term`}
          />
        </section>
      ))}
      {empty.length > 0 && (
        <p className="muted gplan-note" data-testid={`${testId}-empty-terms`}>
          No courses in: {empty.map((term) => term.name).join(', ')}
        </p>
      )}

      <section className="gplan-section">
        <h3>Still to assign</h3>
        {plan.unassignedCourses.length ? (
          <ul className="gplan-list" data-testid={`${testId}-unassigned`}>
            {plan.unassignedCourses.map((c) => (
              <li key={c.courseCode}>
                <strong>{c.courseCode}</strong> {c.courseName} <span className="muted">· {c.creditHours} hours</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Every remaining core and humanities course is assigned.</p>
        )}
        <p className="muted" data-testid={`${testId}-electives-summary`}>
          Electives: {plan.electives.passed} passed, {plan.electives.assigned} assigned
          {plan.electives.stillNeeded > 0 ? `, ${plan.electives.stillNeeded} more needed` : ' — requirement met'}.
        </p>
      </section>
    </div>
  );
}
