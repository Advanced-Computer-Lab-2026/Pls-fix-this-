// Reqs 103-107: an Advisor creates an advising student's graduation plan by assigning every
// remaining course to the next Winter, Spring or Summer term, keeps editing it as a private draft,
// may delete it, and submits it when finished (then it is read-only). A tab on the advising
// details page. The checks shown here are hints while choosing; the server re-checks everything.
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api.js';
import { Button, ConfirmDialog, DataTable, Spinner, StatusBadge, useToast } from '../../components/ui';
import './graduationPlans.css';

// "Summer Round 1" -> "Summer": the catalogue's offering seasons are Winter, Spring and Summer
const termOf = (season) => (season.startsWith('Summer') ? 'Summer' : season);
const sumHours = (courses) => courses.reduce((sum, c) => sum + c.creditHours, 0);
const PLAN_TONES = { Draft: 'info', Submitted: 'warning', Accepted: 'success' };

export function GraduationPlanTab({ studentId, testId = 'graduation-plan' }) {
  const [planning, setPlanning] = useState(null);
  const [error, setError] = useState('');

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

  const saved = (graduationPlan) => setPlanning({ ...planning, hasPlan: true, graduationPlan });
  const deleted = () => setPlanning({ ...planning, hasPlan: false, graduationPlan: null });
  const plan = planning.graduationPlan;

  // Req 104: the creating Advisor keeps editing their plan while it is a draft
  if (plan?.status === 'Draft') {
    return (
      <PlanBuilder
        key={plan.updatedAt}
        planning={planning}
        plan={plan}
        studentId={studentId}
        testId={testId}
        onSaved={saved}
        onDeleted={deleted}
      />
    );
  }
  if (plan) return <PlanView plan={plan} testId={testId} />;
  if (planning.hasPlan) {
    return (
      <p className="notice" data-testid={`${testId}-private`}>
        Another Advisor has already started a graduation plan for this student. It stays private to them
        until it is submitted.
      </p>
    );
  }
  // Plans are only for students who can finish in the next two semesters and Summer
  if (!planning.graduatingWithinYear.eligible) {
    return (
      <div className="notice" data-testid={`${testId}-not-eligible`}>
        <p className="gplan-errors-title">
          This student cannot finish their remaining courses in the next two semesters and Summer, so no
          graduation plan can be created:
        </p>
        <ul className="gplan-errors">
          {planning.graduatingWithinYear.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </div>
    );
  }
  return <PlanBuilder planning={planning} studentId={studentId} testId={testId} onSaved={saved} />;
}

// courseCode -> season, from a saved plan
function choicesOf(plan) {
  const choices = {};
  for (const term of plan?.terms ?? []) {
    for (const course of term.courses) choices[course.courseCode] = term.season;
  }
  return choices;
}

const sameChoices = (a, b) => {
  const set = (c) => Object.entries(c).filter(([, season]) => season).sort().join('|');
  return set(a) === set(b);
};

// --- Building a new plan (103) or editing a draft (104) ------------------------------

function PlanBuilder({ planning, plan, studentId, testId, onSaved, onDeleted }) {
  const toast = useToast();
  const { terms, hourLimits, remainingCourses, electives } = planning;
  const initialChoices = useMemo(() => choicesOf(plan), [plan]);
  // courseCode -> season ('' = not assigned)
  const [choices, setChoices] = useState(initialChoices);
  const unchanged = Boolean(plan) && sameChoices(choices, initialChoices);
  const [saving, setSaving] = useState(false);
  const [saveErrors, setSaveErrors] = useState([]);
  const [errorTitle, setErrorTitle] = useState('');
  // 'submit' | 'delete' | null: the confirm dialog that is open
  const [confirming, setConfirming] = useState(null);

  const assignments = Object.entries(choices)
    .filter(([, season]) => season)
    .map(([courseCode, season]) => ({ courseCode, season }));

  const byCode = useMemo(() => new Map(remainingCourses.map((c) => [c.courseCode, c])), [remainingCourses]);
  const termIndex = useMemo(() => new Map(terms.map((t, i) => [t.season, i])), [terms]);
  const termName = (season) => terms.find((t) => t.season === season)?.name ?? season;

  // A prerequisite that is not a remaining course is passed or being taken now
  function prerequisiteIssues(course) {
    const season = choices[course.courseCode];
    if (!season) return [];
    return course.prerequisites
      .filter((p) => byCode.has(p.courseCode))
      .filter((p) => {
        const at = choices[p.courseCode];
        return !at || termIndex.get(at) >= termIndex.get(season);
      })
      .map((p) => `Needs ${p.courseCode} in an earlier term`);
  }

  const limits = hourLimits.map((limit) => ({
    ...limit,
    assignedHours: sumHours(
      assignments.filter((a) => limit.seasons.includes(a.season)).map((a) => byCode.get(a.courseCode))
    ),
  }));

  const required = remainingCourses.filter((c) => c.courseType !== 'elective');
  const electivePool = remainingCourses.filter((c) => c.courseType === 'elective');
  const electivesNeeded = Math.max(electives.required - electives.passed, 0);
  const electivesChosen = electivePool.filter((c) => choices[c.courseCode]).length;
  const unassignedRequired = required.filter((c) => !choices[c.courseCode]).length;

  const hasIssues =
    limits.some((l) => l.assignedHours > l.maxHours) ||
    remainingCourses.some((c) => prerequisiteIssues(c).length > 0);

  function choose(courseCode, season) {
    setChoices((current) => ({ ...current, [courseCode]: season }));
    setSaveErrors([]);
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
        ? await api.patch(`/graduation-plans/${plan.id}`, { assignments })
        : await api.post('/graduation-plans', { studentId, assignments });
      toast.success(plan ? 'Graduation plan updated' : 'Graduation plan saved as a private draft');
      onSaved(data.graduationPlan);
    });

  // Req 107: unsaved changes are saved first, then the plan is submitted
  const submit = () =>
    run('The plan could not be submitted:', async () => {
      if (!unchanged) await api.patch(`/graduation-plans/${plan.id}`, { assignments });
      const data = await api.post(`/graduation-plans/${plan.id}/submit`);
      toast.success('Graduation plan submitted to the Coordinator');
      onSaved(data.graduationPlan);
    });

  // Req 105
  const remove = () =>
    run('The plan could not be deleted:', async () => {
      await api.del(`/graduation-plans/${plan.id}`);
      toast.success('Graduation plan deleted');
      onDeleted();
    });

  const columns = (selectLabel) => [
    { key: 'courseCode', header: 'Code' },
    { key: 'courseName', header: 'Course' },
    { key: 'creditHours', header: 'Hours', numeric: true },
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
          value={choices[course.courseCode] ?? ''}
          emptyLabel={selectLabel}
          issues={prerequisiteIssues(course)}
          onChange={(season) => choose(course.courseCode, season)}
          testId={`${testId}-term-${course.courseCode}`}
        />
      ),
    },
  ];

  return (
    <div className="gplan" data-testid={`${testId}-builder`}>
      {plan && (
        <div className="gplan-head">
          <StatusBadge status={plan.status} tone="info" testId={`${testId}-status`} />
          <span className="muted">
            Private draft by {plan.createdBy.fullName} · last saved {new Date(plan.updatedAt).toLocaleString()}
          </span>
        </div>
      )}
      <p className="muted gplan-intro">
        Assign every remaining course to one of the next terms. Each course can only go in a season it is
        offered in, after its prerequisites, and each term must stay within its credit-hour limit. An
        unfinished plan is saved as a private draft that only you can see.
      </p>

      <HourLimits limits={limits} testId={testId} />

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
          rowKey="courseCode"
          emptyMessage="No remaining core or humanities courses"
          caption="Remaining courses"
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
          rowKey="courseCode"
          emptyMessage="No electives left to choose from"
          caption="Electives"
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
        {hasIssues && (
          <span className="gplan-hint" data-testid={`${testId}-issues`}>
            Fix the highlighted problems before saving.
          </span>
        )}
        {plan && (
          <Button
            variant="danger"
            onClick={() => setConfirming('delete')}
            disabled={saving}
            testId={`${testId}-delete`}
            className="gplan-delete"
          >
            Delete plan
          </Button>
        )}
        {plan && (
          <Button
            variant="secondary"
            onClick={() => {
              setChoices(initialChoices);
              setSaveErrors([]);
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
          disabled={hasIssues || unchanged || saving}
          testId={plan ? `${testId}-save` : `${testId}-create`}
        >
          {plan ? 'Save changes' : 'Create plan'}
        </Button>
        {plan && (
          <Button
            onClick={() => setConfirming('submit')}
            disabled={hasIssues || saving}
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
        tone="danger"
        loading={saving}
        onConfirm={remove}
        onCancel={() => setConfirming(null)}
        testId={`${testId}-confirm-delete`}
      />
      <p className="muted gplan-note">
        Plan terms: {terms.map((t) => termName(t.season)).join(' → ')}
      </p>
    </div>
  );
}

function TermSelect({ course, terms, value, emptyLabel, issues, onChange, testId }) {
  const allowed = terms.filter((t) => course.offeringSeasons.includes(termOf(t.season)));
  return (
    <div className="gplan-select">
      <select
        className={`field-control ${issues.length ? 'is-invalid' : ''}`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={`Term for ${course.courseCode}`}
        aria-invalid={issues.length ? true : undefined}
        data-testid={testId}
        disabled={!allowed.length}
      >
        <option value="">{allowed.length ? emptyLabel : 'Not offered in the plan terms'}</option>
        {allowed.map((t) => (
          <option key={t.season} value={t.season}>
            {t.name}
          </option>
        ))}
      </select>
      {issues.map((issue) => (
        <span key={issue} className="gplan-issue">
          {issue}
        </span>
      ))}
    </div>
  );
}

function HourLimits({ limits, testId }) {
  return (
    <ul className="gplan-limits" data-testid={`${testId}-limits`}>
      {limits.map((limit) => {
        const over = limit.assignedHours > limit.maxHours;
        return (
          <li key={limit.name} className={`gplan-limit ${over ? 'is-over' : ''}`} data-testid={`${testId}-limit`}>
            <span className="gplan-limit-name">{limit.name}</span>
            <span className="gplan-limit-hours">
              {limit.assignedHours} / {limit.maxHours} hours
            </span>
            <span className="muted gplan-limit-detail">
              Semester {limit.semester} allowance {limit.standardAllowance}
              {limit.approvedExtraHours > 0 ? ` + ${limit.approvedExtraHours} approved` : ''}
              {limit.seasons.length > 1 ? ' · both rounds together' : ''}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

// --- An existing plan (read-only until reqs 104-107) ---------------------------------

function PlanView({ plan, testId }) {
  return (
    <div className="gplan" data-testid={`${testId}-view`}>
      <div className="gplan-head">
        <StatusBadge status={plan.status} tone={PLAN_TONES[plan.status]} testId={`${testId}-status`} />
        <span className="muted">
          Created by {plan.createdBy.fullName}
          {plan.submittedAt ? ` · submitted ${new Date(plan.submittedAt).toLocaleString()}` : ''}
        </span>
      </div>
      {plan.status === 'Submitted' && (
        <p className="notice" data-testid={`${testId}-awaiting`}>
          Submitted and awaiting the Coordinator&apos;s decision. The plan is read-only until then.
        </p>
      )}

      <HourLimits limits={plan.hourLimits} testId={testId} />

      {plan.terms.map((term) => (
        <section key={term.season} className="gplan-section">
          <h3>
            {term.name} <span className="muted gplan-count">{term.creditHours} hours</span>
          </h3>
          <DataTable
            columns={[
              { key: 'courseCode', header: 'Code' },
              { key: 'courseName', header: 'Course' },
              { key: 'courseType', header: 'Type' },
              { key: 'creditHours', header: 'Hours', numeric: true },
            ]}
            rows={term.courses}
            rowKey="courseCode"
            emptyMessage="No courses in this term"
            caption={term.name}
            testId={`${testId}-term`}
          />
        </section>
      ))}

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
