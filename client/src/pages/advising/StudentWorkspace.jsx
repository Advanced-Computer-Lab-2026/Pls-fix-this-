// Everything about one student, in tabs, for staff. The tabs depend on the viewer's role and the
// student's type (§16 simplicity: show only what this person can use). The tab and term live in the
// URL so a reload or Back keeps them.
//   student: { id (database id), studentId (university ID), fullName, studentType, ... }
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDate, formatDateTime } from '../../lib/format.js';
import { useLoad, usePaged } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { useSession } from '../../session/SessionContext.jsx';
import { defaultTerm, useTerms } from '../../components/schedule/TermSelect.jsx';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import {
  Badge, Button, DataTable, DescriptionList, Dialog, EmptyState, Field, FilterBar, FilterSelect, Icon, Notice, Pagination, Panel,
  SearchField, Select, Skeleton, StatusBadge, Tabs, TextArea, Toolbar, useToast,
} from '../../components/ui';
import { AcademicHistory } from '../academic/AcademicHistory.jsx';
import { Transcript } from '../academic/Transcript.jsx';
import { PreferencesView } from '../academic/PreferencesView.jsx';
import { reasonLabel, standingLabel, studentTypeLabel } from '../students/studentFormat.js';
import { DraftSchedule, PROGRESSION } from './DraftSchedule.jsx';
import { CourseDetailsDialog } from './CourseDetailsDialog.jsx';
import { BachelorProjectPanel } from './BachelorProject.jsx';
import { GraduationPlanTab } from '../graduation-plans/GraduationPlanTab.jsx';
import { ExitExamHistory, ExpandChevron, ExtraHoursHistory } from '../requests/RequestHistory.jsx';
import { CostTotal, SettlementBadge, settlementLabel } from '../requests/ExtraHoursCost.jsx';
import { activityColumns } from '../requests/ActivityHistoryPage.jsx';
import '../schedule/schedule.css';
import '../academic/academic.css';
import './advising.css';

const ALL_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'schedule', label: 'Schedule' },
  { id: 'history', label: 'Academic history' },
  { id: 'transcript', label: 'Transcript' },
  { id: 'preferences', label: 'Preferences' },
  { id: 'mandatory', label: 'Eligible/Mandatory' }, // reqs 61, 64 and 70
  { id: 'extra', label: 'Extra hours' },
  { id: 'exit', label: 'Exit exam' },
  { id: 'graduation', label: 'Graduation plan' }, // Team 5: reqs 103-107
  { id: 'activity', label: 'Activity' },
];

// mine: the viewer is the student's assigned Advisor. Only they build the graduation plan (reqs
// 103-107), so only they get its tab. Other Advisors see only the plans they submitted, and
// Coordinators every submitted plan, from Graduation plans.
function tabsFor(role, advising, mine) {
  if (!advising) return ['overview', 'schedule'];
  if (role === 'administrator') return ['overview', 'schedule', 'activity'];
  const ids = ALL_TABS.map((t) => t.id).filter((id) => id !== 'graduation' || (role === 'advisor' && mine));
  if (role === 'coordinator') return ids;
  return ids.filter((id) => id !== 'activity');
}

export function StudentWorkspace({ student }) {
  const { user } = useSession();
  const [query, setQuery] = useQueryState();
  const advising = student.studentType === 'advising';
  const mine = Boolean(student.assignedAdvisor?.gucEmail) && student.assignedAdvisor.gucEmail === user.email;
  const allowed = tabsFor(user.role, advising, mine);
  const tab = allowed.includes(query.tab) ? query.tab : 'overview';
  const { data: terms } = useTerms();
  const termId = query.termId ?? defaultTerm(terms ?? [])?._id;
  const setTerm = (id) => setQuery({ termId: id });

  // The graduation plan saves its draft before another tab opens; when it cannot, a popup says why
  // and the Advisor stays to fix it or leaves without saving
  const leaveGuard = useRef(null);
  const [leaving, setLeaving] = useState(null); // { to, message } while the popup is open
  const [checking, setChecking] = useState(false);
  const openTab = (t) => setQuery({ tab: t === 'overview' ? '' : t });
  async function changeTab(t) {
    if (t === tab || checking) return;
    if (tab !== 'graduation' || !leaveGuard.current) return openTab(t);
    setChecking(true);
    const result = await leaveGuard.current();
    setChecking(false);
    if (result.ok) openTab(t);
    else setLeaving({ to: t, message: result.message });
  }

  return (
    <>
      <Dialog
        open={Boolean(leaving)}
        title="The draft could not be saved"
        description="Your changes to the graduation plan are not saved yet."
        onClose={() => setLeaving(null)}
        cancelLabel="Stay and fix it"
        submitLabel="Leave without saving"
        destructive
        onSubmit={() => {
          const to = leaving.to;
          setLeaving(null);
          openTab(to);
        }}
      >
        {leaving && (
          <Notice tone="danger">
            <ul className="rows">
              {leaving.message.split('; ').map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </Notice>
        )}
      </Dialog>
      <div className="workspace-tabs">
        <Tabs
          label="Student"
          value={tab}
          onChange={changeTab}
          tabs={ALL_TABS.filter((t) => allowed.includes(t.id)).map((t) =>
            t.id === 'schedule' && advising && user.role !== 'administrator' ? { ...t, label: 'Draft schedule' } : t
          )}
        />
      </div>
      {tab === 'overview' && <Overview student={student} advising={advising} />}
      {tab === 'schedule' &&
        (advising && user.role !== 'administrator' ? (
          <DraftSchedule student={student} terms={terms} termId={termId} onTermChange={setTerm} />
        ) : (
          <ScheduleView student={student} terms={terms} termId={termId} onTermChange={setTerm} />
        ))}
      {tab === 'history' && <AcademicHistory studentId={student.studentId} />}
      {tab === 'transcript' && <Transcript studentId={student.studentId} />}
      {tab === 'preferences' && <PreferencesTab student={student} terms={terms} termId={termId} onTermChange={setTerm} />}
      {tab === 'mandatory' && <MandatoryTab student={student} terms={terms} termId={termId} onTermChange={setTerm} />}
      {tab === 'extra' && <ExtraHoursTab student={student} terms={terms} termId={termId} mine={mine} />}
      {tab === 'exit' && <ExitExamTab student={student} mine={mine} />}
      {tab === 'graduation' && <GraduationPlanTab studentId={student.studentId} leaveGuardRef={leaveGuard} />}
      {tab === 'activity' && <ActivityTab student={student} />}
    </>
  );
}

// What each stored advising reason means, in a line an advisor can act on
const REASON_EXPLANATIONS = {
  probation: 'GPA is on probation, so the credit-hour allowance is reduced by 25% and can’t be increased.',
  failed_courses: 'Has failed courses that must be taken again (see Eligible/Mandatory).',
  unattended_courses: 'Missed courses (FA) that must be taken again (see Eligible/Mandatory).',
  graduation: 'Close to graduating: the remaining courses need planning.',
  transfer: 'Transferred from another program or university, so earlier courses don’t follow the standard plan.',
  other: 'Advised for another reason given by the faculty.',
};

// An icon for each advising reason
const REASON_ICONS = {
  probation: 'alert',
  failed_courses: 'transcript',
  unattended_courses: 'clock',
  undeclared_major: 'courses',
  transfer: 'swap',
  graduation: 'history',
};

// ---------- Overview: the facts, and for advising students the advising summary (req 59) ----------
function Overview({ student, advising }) {
  const { data: summary } = useLoad(
    () => (advising ? api.get(`/advising/students/${student.studentId}/summary`).then((d) => d.advisingSummary).catch(() => null) : null),
    [student.studentId, advising]
  );
  const b = summary?.bachelorEligibility;
  const reasons = summary?.advisingReasons ?? student.advisingReasons ?? [];

  return (
    <div className="stack">
      <Panel title="Details">
        <DescriptionList
          items={[
            { label: 'Student ID', value: <span className="tabular">{student.studentId}</span> },
            { label: 'GUC email', value: student.gucEmail },
            { label: 'Type', value: studentTypeLabel(student.studentType) },
            { label: 'Major', value: student.major },
            { label: 'Semester', value: student.currentSemester },
            { label: 'Standing', value: standingLabel(student.academicStanding) },
            advising && { label: 'Advisor', value: student.assignedAdvisor?.fullName ?? 'Not assigned' },
            { label: 'Workflow status', value: <StatusBadge status={student.workflowStatus} /> },
            student.blockingStep && student.blockingStep !== 'None' && { label: 'Waiting on', value: student.blockingStep, wide: true },
          ]}
        />
      </Panel>
      {/* Why the student is advised: each reason on its own row, named, with what it means */}
      {advising && (
        <Panel title={reasons.length > 1 ? 'Advising reasons' : 'Advising reason'} description="Why this student is in the advising system.">
          {reasons.length ? (
            <ul className="advising-reasons">
              {reasons.map((r) => (
                <li key={r} className="advising-reason">
                  <span className="advising-reason-icon" aria-hidden="true">
                    <Icon name={REASON_ICONS[r] ?? 'info'} size={18} />
                  </span>
                  <span className="advising-reason-text">
                    <strong>{reasonLabel(r)}</strong>
                    {REASON_EXPLANATIONS[r] && <span>{REASON_EXPLANATIONS[r]}</span>}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-callout text-secondary">No reason recorded.</p>
          )}
        </Panel>
      )}
      {advising && (
        <div className="columns-2">
          <Panel title="Credit-hour allowance">
            {!summary ? (
              <Skeleton width="60%" />
            ) : (
              <div className="stack-sm">
                <div className="figures">
                  <div className="figure">
                    <span className="figure-value">{summary.allowance.allowedHours ?? '—'}</span>
                    <span className="figure-label">Allowed hours this term</span>
                  </div>
                  <div className="figure">
                    <span className="figure-value">{summary.allowance.standardHours ?? '—'}</span>
                    <span className="figure-label">Standard for semester {summary.allowance.currentSemester}</span>
                  </div>
                </div>
                <p className="text-footnote text-secondary">
                  {summary.allowance.canIncrease ? 'Extra hours can be requested.' : 'On probation: the allowance can’t be increased.'}
                </p>
              </div>
            )}
          </Panel>
          {/* Reqs 59-60: eligibility, and adding the project to the Winter or Spring schedule */}
          <BachelorProjectPanel student={student} eligibility={b} />
        </div>
      )}
    </div>
  );
}

function TermToolbar({ terms, termId, onTermChange, children }) {
  return (
    <Toolbar>
      <FilterSelect
        label="Term"
        anyLabel={terms ? 'Choose a term' : 'Loading…'}
        value={termId ?? ''}
        onChange={onTermChange}
        options={(terms ?? []).map((t) => ({ value: t._id, label: t.name }))}
      />
      {children}
    </Toolbar>
  );
}

// ---------- A schedule, read-only (normal students, or an administrator) ----------
function ScheduleView({ student, terms, termId, onTermChange }) {
  const { data, error } = useLoad(
    () => (termId ? api.get(`/students/${student.id}/schedule`, { termId }).then((d) => d.schedule) : null),
    [student.id, termId]
  );
  return (
    <Panel padded={false}>
      <TermToolbar terms={terms} termId={termId} onTermChange={onTermChange}>
        {data && (
          <span className="inline toolbar-end">
            {data.group && <Badge>{`Group ${data.group}`}</Badge>}
            <StatusBadge status={data.status} />
          </span>
        )}
      </TermToolbar>
      <div className="panel-body">
        {error ? (
          <EmptyState icon="terms" title={error.status === 404 ? 'No schedule in this term' : 'Couldn’t load the schedule'}>
            {error.status === 404 ? 'Choose another term, or assign the student first.' : error.message}
          </EmptyState>
        ) : data ? (
          <WeeklySchedule slots={data.slots} />
        ) : (
          <Skeleton width="100%" height="14rem" />
        )}
      </div>
    </Panel>
  );
}

// ---------- Preferences (req 58) ----------
function PreferencesTab({ student, terms, termId, onTermChange }) {
  const { data, error } = useLoad(
    () => (termId ? api.get(`/schedule-preferences/students/${student.studentId}/terms/${termId}`) : null),
    [student.studentId, termId]
  );
  return (
    <Panel padded={false}>
      <TermToolbar terms={terms} termId={termId} onTermChange={onTermChange} />
      <div className="panel-body">
        {error ? (
          <Notice tone="danger">{error.message}</Notice>
        ) : !data ? (
          <Skeleton width="60%" />
        ) : (
          <div className="stack-sm">
            {data.preferences && (
              <p className="text-footnote text-secondary">
                Version {data.preferences.version}, updated {formatDateTime(data.preferences.updatedAt)}
              </p>
            )}
            <PreferencesView preferences={data.preferences} message={data.message} disclaimer={data.disclaimer} />
          </div>
        )}
      </div>
    </Panel>
  );
}

// ---------- Mandatory courses (reqs 61, 64): the candidates and removal requests ----------
const REMOVAL_REASONS = {
  first_makeup: 'Takes the first makeup exam',
  second_makeup: 'Takes the second makeup exam',
  over_157_hours: 'Completed over 157 hours (deferral)',
  restricted_pair: 'Can’t be taken with another course',
};

// One tab for what the student must and may take: the mandatory courses first (req 61) with the
// approved removals folded under them (req 64), then the courses eligible in a term (Team 3, req 70)
function MandatoryTab({ student, terms, termId, onTermChange }) {
  const toast = useToast();
  const { data: candidates } = useLoad(
    () => api.get(`/advising/students/${student.studentId}/mandatory-candidates`).then((d) => d.mandatoryCandidates),
    [student.studentId]
  );
  const { data: removals, reload } = useLoad(() => api.get(`/mandatory-removals/students/${student.studentId}`), [student.studentId]);
  const [requesting, setRequesting] = useState(null);
  const [viewing, setViewing] = useState(null); // a mandatory course whose details are open
  const requestOf = (code) => removals?.removalRequests.find((r) => r.courseCode === code && r.status !== 'Rejected');
  const approvedRemovals = (removals?.removalRequests ?? []).filter((r) => r.status === 'Approved');
  const mandatoryCodes = (candidates ?? []).map((c) => c.courseCode);

  return (
    <div className="stack">
      <Panel
        className="list-panel"
        title="Mandatory courses"
        description="Failed or unattended courses the student must take again."
        actions={candidates && (candidates.length ? <Badge tone="danger">{candidates.length}</Badge> : <Badge tone="success">None</Badge>)}
      >
        {!candidates ? (
          <Skeleton width="60%" />
        ) : candidates.length === 0 ? (
          // Nothing left to take again: the "None" badge says so; the approved removals below say why.
          // With no removals either, one quiet line keeps the panel from looking empty.
          approvedRemovals.length === 0 && (
            <p className="text-secondary">The student has no failed or unattended course to take again.</p>
          )
        ) : (
          <ul className="rows" data-testid="mandatory-list">
            {candidates.map((c) => {
              const r = requestOf(c.courseCode);
              return (
                <li key={c.courseCode} className="inline-between">
                  <span className="cell-two">
                    {/* the course opens its details, like a row of the eligible courses */}
                    <button type="button" className="course-link" onClick={() => setViewing(c)}>
                      <strong className="tabular">{c.courseCode}</strong> {c.courseName}
                    </button>
                    <span className="inline">
                      <Badge tone={c.reason === 'failed' ? 'danger' : 'warning'}>{c.reason}</Badge>
                      {c.lastAttempt
                        ? `Last attempt ${c.lastAttempt.season} ${c.lastAttempt.academicYear} · ${c.lastAttempt.grade}`
                        : 'Never taken'}
                    </span>
                  </span>
                  {r ? (
                    <StatusBadge status={r.status} />
                  ) : (
                    removals?.canRequest && (
                      <Button size="sm" variant="plain" onClick={() => setRequesting(c)}>
                        Request removal
                      </Button>
                    )
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {/* Courses whose removal the coordinator approved: no longer mandatory. A pending request shows
            on its course's row above; a rejected one leaves the course mandatory. */}
        {approvedRemovals.length > 0 && (
          <details
            className={`removed-list${candidates?.length ? '' : ' is-first'}`}
            open={candidates?.length === 0 || undefined}
          >
            <summary>
              <Icon name="chevron-down" size={16} />
              <span>Removed by the coordinator</span>
              <span className="removed-list-count tabular">{approvedRemovals.length}</span>
            </summary>
            <ul className="removed-rows">
              {approvedRemovals.map((r) => (
                <li key={r.id} className="removed-row">
                  <span className="removed-row-main">
                    <span className="removed-row-title">
                      <strong className="tabular">{r.courseCode}</strong> {r.courseName}
                    </span>
                    <span className="text-footnote text-secondary">
                      {REMOVAL_REASONS[r.reason] ?? r.reason} · requested by {r.requestedBy?.fullName ?? '—'}
                      {r.decidedBy?.fullName ? ` · approved by ${r.decidedBy.fullName}` : ' · approved'}
                      {r.decidedAt ? ` on ${formatDate(r.decidedAt)}` : ''}
                    </span>
                    {r.responseNote && <span className="removed-row-note">“{r.responseNote}”</span>}
                  </span>
                  <Badge tone="success">Removed</Badge>
                </li>
              ))}
            </ul>
          </details>
        )}
      </Panel>

      <EligibleCourses student={student} terms={terms} termId={termId} onTermChange={onTermChange} mandatoryCodes={mandatoryCodes} />

      {viewing && (
        <CourseDetailsDialog
          courseCode={viewing.courseCode}
          badges={
            <span className="inline">
              <Badge tone="danger">Mandatory</Badge>
              <Badge tone={viewing.reason === 'failed' ? 'danger' : 'warning'}>{viewing.reason}</Badge>
            </span>
          }
          onClose={() => setViewing(null)}
        />
      )}

      {requesting && (
        <RemovalDialog
          student={student}
          course={requesting}
          onClose={() => setRequesting(null)}
          onDone={() => {
            setRequesting(null);
            toast.success('Removal requested');
            reload();
          }}
        />
      )}
    </div>
  );
}

function RemovalDialog({ student, course, onClose, onDone }) {
  // Every reason with whether it applies to this student and course, and why not (req 64)
  const { data: reasons, error: reasonsError } = useLoad(
    () =>
      api
        .get(`/mandatory-removals/students/${student.studentId}/reasons`, { courseCode: course.courseCode })
        .then((d) => d.reasons),
    [student.studentId, course.courseCode]
  );
  const [reason, setReason] = useState('');
  const [paired, setPaired] = useState('');
  const [details, setDetails] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Start on the first reason that applies
  useEffect(() => {
    if (reasons && !reason) setReason(reasons.find((r) => r.applicable)?.reason ?? '');
  }, [reasons, reason]);

  const chosen = reasons?.find((r) => r.reason === reason);
  const applicable = (reasons ?? []).filter((r) => r.applicable);
  const notApplicable = (reasons ?? []).filter((r) => !r.applicable);
  const noneApplies = reasons && !applicable.length;

  async function send() {
    setSaving(true);
    setError('');
    try {
      await api.post('/mandatory-removals', {
        studentId: student.studentId,
        courseCode: course.courseCode,
        reason,
        ...(reason === 'restricted_pair' ? { pairedCourseCode: paired } : {}),
        details: details.trim(),
      });
      onDone();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  // No reason applies to this course for this student: a message instead of the form, saying why
  if (noneApplies) {
    return (
      <Dialog
        open
        side="right"
        title="Removal not applicable"
        description={`A removal can’t be requested for ${course.courseCode} for this student: none of the removal reasons apply.`}
        onClose={onClose}
        cancelLabel="Close"
      >
        <ul className="reason-why-list">
          {reasons.map((r) => (
            <li key={r.reason}>
              <strong>{REMOVAL_REASONS[r.reason] ?? r.reason}</strong>
              {r.why ? <span>{r.why}</span> : null}
            </li>
          ))}
        </ul>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      side="right"
      title={`Remove ${course.courseCode} from the mandatory list?`}
      description="The coordinator decides. Approved courses leave the list and the student’s draft."
      onClose={onClose}
      submitLabel="Send request"
      onSubmit={send}
      submitting={saving}
      submitDisabled={!chosen?.applicable || (reason === 'restricted_pair' && !paired)}
    >
      {(error || reasonsError) && <Notice tone="danger">{error || reasonsError.message}</Notice>}

      {/* The course being removed, in one line */}
      <div className="removal-course">
        <span className="removal-course-name">
          <strong className="tabular">{course.courseCode}</strong> {course.courseName}
        </span>
        <span className="removal-course-meta">
          <Badge tone={course.reason === 'failed' ? 'danger' : 'warning'}>{course.reason}</Badge>
          {course.lastAttempt
            ? `Last attempt ${course.lastAttempt.season} ${course.lastAttempt.academicYear} · ${course.lastAttempt.grade}`
            : 'Never taken'}
        </span>
      </div>

      {/* Only the reasons that apply can be picked; the others fold into one line that says why not */}
      <fieldset className="reason-options">
        <legend className="field-label">Reason</legend>
        {!reasons ? (
          <Skeleton width="70%" height="2.75rem" />
        ) : (
          <div className="reason-grid">
            {applicable.map((r) => (
              <label key={r.reason} className={`reason-option${reason === r.reason ? ' is-on' : ''}`}>
                <input
                  type="radio"
                  name="removal-reason"
                  value={r.reason}
                  checked={reason === r.reason}
                  onChange={() => setReason(r.reason)}
                />
                <span className="reason-option-title">{REMOVAL_REASONS[r.reason] ?? r.reason}</span>
              </label>
            ))}
          </div>
        )}
        {notApplicable.length > 0 && (
          <details className="reason-unavailable">
            <summary>
              {notApplicable.length} other reason{notApplicable.length === 1 ? ' doesn’t' : 's don’t'} apply
            </summary>
            <ul>
              {notApplicable.map((r) => (
                <li key={r.reason}>
                  <strong>{REMOVAL_REASONS[r.reason] ?? r.reason}</strong>
                  {r.why ? <span>{r.why}</span> : null}
                </li>
              ))}
            </ul>
          </details>
        )}
      </fieldset>

      {reason === 'restricted_pair' && chosen?.applicable && (
        <Field label="Can’t be taken with">
          <Select value={paired} onChange={(e) => setPaired(e.target.value)}>
            <option value="">Choose the CS, Math or Physics course</option>
            {chosen.pairOptions.map((c) => (
              <option key={c.courseCode} value={c.courseCode}>
                {c.courseCode} {c.courseName}
              </option>
            ))}
          </Select>
        </Field>
      )}

      <Field label="Explanation" hint={`${details.trim().length}/1000`}>
        <TextArea
          value={details}
          maxLength={1000}
          rows={3}
          onChange={(e) => setDetails(e.target.value)}
          placeholder="Why this course should leave the student’s mandatory list"
        />
      </Field>
    </Dialog>
  );
}

// Req 70 (Team 3's list): the courses the student may take in a term, in Team 3's order. Only the
// student's own Advisor and Coordinators may see it; anyone else gets the server's message.
// Shown like the other lists: search and filters on top, a table, pages under it; a row opens the
// course's details (mandatory or not).
const ELIGIBLE_TYPES = [
  { value: 'core', label: 'Core' },
  { value: 'elective', label: 'Elective' },
  { value: 'huma', label: 'Humanities' },
];
const PROGRESSION_OPTIONS = Object.entries(PROGRESSION).map(([value, p]) => ({ value, label: p.label }));

function EligibleCourses({ student, terms, termId, onTermChange, mandatoryCodes }) {
  const { data: eligible, error } = useLoad(
    () => (termId ? api.get(`/eligible-courses/${student.studentId}`, { termId }) : null),
    [student.studentId, termId]
  );
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [progression, setProgression] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null); // the course whose details are shown

  const courses = eligible?.courses ?? [];
  const words = search.trim().toLowerCase();
  const shown = courses.filter(
    (c) =>
      (!words || `${c.courseCode} ${c.courseName}`.toLowerCase().includes(words)) &&
      (!type || c.courseType === type) &&
      (!progression || c.progression === progression)
  );
  const narrowed = Boolean(words || type || progression);
  const paged = usePaged(shown, page, 10);
  // a new search or filter starts again on page 1
  const filter = (set) => (value) => {
    set(value);
    setPage(1);
  };
  const badgesOf = (c) => {
    const p = PROGRESSION[c.progression];
    return (
      <span className="inline">
        {/* the course's type is shown by the dialog itself */}
        {mandatoryCodes.includes(c.courseCode) && <Badge tone="danger">Mandatory</Badge>}
        {p && <Badge tone={p.tone}>{p.label}</Badge>}
      </span>
    );
  };

  return (
    <Panel
      padded={false}
      title="Eligible courses"
      description="Courses the student may take in the term: prerequisites met, not yet completed, offered for their major."
      actions={eligible && <Badge tone="accent">{courses.length}</Badge>}
    >
      <Toolbar>
        {/* the term stays in view, like the other tabs; type and semester sit under Filters */}
        <FilterSelect
          label="Term"
          anyLabel={terms ? 'Choose a term' : 'Loading…'}
          value={termId ?? ''}
          onChange={(v) => {
            onTermChange(v);
            setPage(1);
          }}
          options={(terms ?? []).filter((t) => t.phase !== 'ended').map((t) => ({ value: t._id, label: t.name }))}
        />
        <SearchField value={search} onChange={filter(setSearch)} placeholder="Search by code or name" />
        <FilterBar
          count={eligible ? shown.length : undefined}
          noun="courses"
          onClearAll={() => {
            setSearch('');
            setType('');
            setProgression('');
            setPage(1);
          }}
          filters={[
            <FilterSelect key="type" label="Type" value={type} onChange={filter(setType)} options={ELIGIBLE_TYPES} />,
            <FilterSelect key="semester" label="Semester" value={progression} onChange={filter(setProgression)} options={PROGRESSION_OPTIONS} />,
          ]}
        />
      </Toolbar>
      {error ? (
        <div className="panel-body">
          <Notice tone={error.status === 403 ? 'info' : 'danger'}>{error.message}</Notice>
        </div>
      ) : !termId ? (
        <EmptyState icon="terms" title="Choose a term" />
      ) : (
        <>
          <DataTable
            label="Eligible courses"
            rows={paged.pageRows}
            rowKey={(c) => c.courseCode}
            loading={!eligible}
            onRowClick={(c) => setOpen(c)}
            empty={
              narrowed
                ? { icon: 'search', title: 'No courses match', text: 'Try another search or clear the filters.' }
                : { icon: 'courses', title: 'No eligible courses in this term' }
            }
            columns={[
              {
                key: 'course',
                header: 'Course',
                render: (c) => (
                  <span className="cell-two">
                    <strong className="tabular nowrap">{c.courseCode}</strong>
                    <span className="cell-clamp-2">{c.courseName}</span>
                  </span>
                ),
              },
              {
                key: 'type',
                header: 'Type',
                render: (c) => (
                  <span className="inline">
                    {ELIGIBLE_TYPES.find((t) => t.value === c.courseType)?.label ?? c.courseType}
                    {mandatoryCodes.includes(c.courseCode) && <Badge tone="danger">Mandatory</Badge>}
                  </span>
                ),
              },
              {
                key: 'progression',
                header: 'Semester',
                render: (c) => {
                  const p = PROGRESSION[c.progression];
                  return p ? <Badge tone={p.tone}>{p.label}</Badge> : '—';
                },
              },
              { key: 'creditHours', header: 'Credit hours', align: 'end' },
            ]}
          />
          <Pagination {...paged} onPage={setPage} noun="courses" />
        </>
      )}
      {open && <CourseDetailsDialog courseCode={open.courseCode} badges={badgesOf(open)} onClose={() => setOpen(null)} />}
    </Panel>
  );
}

// ---------- Extra hours (reqs 83, 95-96) ----------
// mine: the viewer is the student's assigned Advisor; only they may request extra hours (req 83)
function ExtraHoursTab({ student, terms, termId, mine }) {
  const { user } = useSession();
  const toast = useToast();
  const navigate = useNavigate();
  const isAdvisor = user.role === 'advisor';
  const { data: rows, reload } = useLoad(
    () =>
      isAdvisor
        ? api.get('/extra-hours-requests/mine').then((d) => (d.data ?? []).filter((r) => r.student?.studentId === student.studentId))
        : api.get('/extra-hours-requests', { studentId: student.studentId, limit: 100 }).then((d) => d.data ?? []),
    [student.studentId, isAdvisor]
  );
  const [historyOf, setHistoryOf] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  // Req 83: the request is made on a screen of its own; its Back comes back to this tab.
  // A student on probation can't get extra hours (req 59), so the advisor is told here instead.
  function startRequest() {
    if (student.academicStanding === 'probation') {
      setError(`${student.fullName} is on probation, and students on probation are not allowed extra credit hours.`);
      return;
    }
    setError('');
    navigate(`/advising/${student.studentId}/extra-hours/new${termId ? `?termId=${termId}` : ''}`);
  }

  async function withdraw(r) {
    setBusy(r.id);
    setError('');
    try {
      await api.patch(`/extra-hours-requests/${r.id}/withdraw`);
      toast.success('Request withdrawn');
      reload();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="stack">
      {error && <Notice tone="danger">{error}</Notice>}
      <Panel
        padded={false}
        title="Extra-hours requests"
        description="Hours above the allowance, approved by a coordinator."
        actions={
          isAdvisor && mine && (
            <Button size="sm" icon="plus" onClick={startRequest} data-testid="request-extra-hours">
              Request extra hours
            </Button>
          )
        }
      >
        <DataTable
          label="Extra-hours requests"
          rows={rows ?? []}
          rowKey={(r) => r.id}
          loading={!rows}
          // The coordinator opens the full request (itemized cost, payment, decision); for the Advisor
          // its history (req 95) opens in place under the row, and clicking again closes it
          onRowClick={(r) => (isAdvisor ? setHistoryOf((open) => (open === r.id ? null : r.id)) : navigate(`/extra-hours/${r.id}`))}
          expandedKey={isAdvisor ? historyOf : undefined}
          // keyed on the decision, so it reloads after a withdrawal
          renderExpanded={isAdvisor ? (r) => <ExtraHoursHistory key={`${r.id}-${r.decision}`} requestId={r.id} /> : undefined}
          empty={{ icon: 'hours', title: 'No requests', text: 'Extra-hours requests for this student show here.' }}
          columns={[
            ...(isAdvisor ? [{ key: 'open', header: <span className="visually-hidden">History</span>, width: '2.5rem', render: () => <ExpandChevron /> }] : []),
            // Req 84's order (this is one student, so no student column); clicking opens the details
            { key: 'advisor', header: 'Requesting Advisor', render: (r) => r.requestedBy?.fullName ?? '—' },
            { key: 'courses', header: 'Requested courses', render: (r) => r.courses.map((c) => c.courseCode).join(', ') },
            { key: 'hours', header: 'Hours', align: 'end', render: (r) => r.requestedHours },
            // The coordinator sees the itemized cost on the request's own page (the row opens it)
            ...(isAdvisor ? [{ key: 'cost', header: 'Itemized cost', align: 'end', render: (r) => <CostTotal cost={r.cost} /> }] : []),
            { key: 'decision', header: 'Coordinator decision', render: (r) => <StatusBadge status={r.decision} /> },
            { key: 'settlementOption', header: 'Settlement option', render: (r) => (r.settlementOption && r.settlementOption !== 'none' ? settlementLabel(r.settlementOption) : <span className="text-secondary">—</span>) },
            { key: 'settlementStatus', header: 'Settlement status', render: (r) => <SettlementBadge status={r.settlementStatus} /> },
            { key: 'submittedAt', header: 'Submission date', render: (r) => formatDate(r.submittedAt) },
            {
              key: 'actions',
              header: <span className="visually-hidden">Actions</span>,
              align: 'end',
              render: (r) =>
                isAdvisor &&
                r.decision === 'Pending' && (
                  <Button
                    size="sm"
                    variant="plain"
                    loading={busy === r.id}
                    onClick={(e) => {
                      e.stopPropagation(); // the row itself opens the history
                      withdraw(r);
                    }}
                  >
                    Withdraw
                  </Button>
                ),
            },
          ]}
        />
      </Panel>
    </div>
  );
}

// ---------- Exit exam (reqs 108-109) ----------
// mine: the viewer is the student's assigned Advisor; only they may request an exit exam (req 108).
// The request is made on a screen of its own. Whether one is possible is checked first, so the button
// is off from the start when it is not, with the reasons beside it.
function ExitExamTab({ student, mine }) {
  const { user } = useSession();
  const navigate = useNavigate();
  const isAdvisor = user.role === 'advisor';
  const canAsk = isAdvisor && mine;
  // Advisors see their own students' requests; coordinators search all of them by this student's ID
  const { data: rows, error } = useLoad(
    () =>
      (isAdvisor ? api.get('/exit-exam-requests/mine') : api.get('/exit-exam-requests', { studentId: student.studentId, limit: 100 }))
        .then((d) => (d.data ?? []).filter((r) => r.student?.studentId === student.studentId)),
    [student.studentId, isAdvisor]
  );
  const { data: eligibility } = useLoad(
    () => (canAsk ? api.get('/exit-exam-requests/eligibility', { studentId: student.studentId }).then((d) => d.data) : null),
    [student.studentId, canAsk]
  );
  const [openId, setOpenId] = useState(null);
  const blocked = eligibility && !eligibility.canRequest;

  return (
    <div className="stack">
      {error && <Notice tone="danger">{error.message}</Notice>}
      {canAsk && blocked && (
        <Notice tone="warning" title="An exit exam can’t be requested for this student">
          <ul className="exit-blockers">
            {eligibility.blockers.map((b) => (
              <li key={b.rule}>
                <strong>{b.title}.</strong> {b.message}
              </li>
            ))}
          </ul>
        </Notice>
      )}
      <Panel
        padded={false}
        title="Exit-exam requests"
        description="When the student's one remaining failed course cannot be placed before graduation, an approved exit exam can cover it in the graduation plan."
        actions={
          canAsk && (
            <Button
              size="sm"
              icon="plus"
              disabled={!eligibility || blocked}
              onClick={() => navigate(`/advising/${student.studentId}/exit-exam/new`)}
              data-testid="request-exit-exam"
            >
              Request exit exam
            </Button>
          )
        }
      >
        <DataTable
          label="Exit-exam requests"
          rows={rows ?? []}
          rowKey={(r) => r.id}
          loading={!rows && !error}
          // The coordinator opens the full request to decide on it; for the Advisor its history
          // opens in place under the row (like extra hours), and clicking again closes it
          onRowClick={(r) => (isAdvisor ? setOpenId((open) => (open === r.id ? null : r.id)) : navigate(`/exit-exams/${r.id}`))}
          expandedKey={isAdvisor ? openId : undefined}
          renderExpanded={isAdvisor ? (r) => <ExitExamHistory request={r} /> : undefined}
          empty={{ icon: 'requests', title: 'No requests', text: 'Exit-exam requests for this student show here.' }}
          columns={[
            ...(isAdvisor ? [{ key: 'open', header: <span className="visually-hidden">History</span>, width: '2.5rem', render: () => <ExpandChevron /> }] : []),
            {
              key: 'course',
              header: 'Course',
              render: (r) => (
                <span className="cell-two">
                  <strong className="tabular">{r.course.courseCode}</strong>
                  <span className="cell-clamp-2">{r.course.courseName}</span>
                </span>
              ),
            },
            { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status ?? r.decision} /> },
            { key: 'submittedAt', header: 'Sent', render: (r) => formatDate(r.submittedAt) },
          ]}
        />
      </Panel>
    </div>
  );
}

// ---------- Activity (req 123 for one student) ----------
function ActivityTab({ student }) {
  const { data, error } = useLoad(() => api.get(`/activity-history/students/${student.studentId}`, { limit: 100 }), [student.studentId]);
  return (
    <Panel padded={false} title="Schedule activity" description="Who processed or reopened this student’s schedule.">
      {error && (
        <div className="panel-body">
          <Notice tone="danger">{error.message}</Notice>
        </div>
      )}
      <DataTable
        label="Activity"
        rows={data?.data ?? []}
        rowKey={(r) => r.id}
        loading={!data && !error}
        empty={{ icon: 'history', title: 'No activity yet' }}
        columns={activityColumns({ withStudent: false })}
      />
    </Panel>
  );
}
