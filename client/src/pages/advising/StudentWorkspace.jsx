// Everything about one student, in tabs, for staff. The tabs depend on the viewer's role and the
// student's type (§16 simplicity: show only what this person can use). The tab and term live in the
// URL so a reload or Back keeps them.
//   student: { id (database id), studentId (university ID), fullName, studentType, ... }
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDate, formatDateTime, formatMoney } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { useSession } from '../../session/SessionContext.jsx';
import { defaultTerm, useTerms } from '../../components/schedule/TermSelect.jsx';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import {
  Badge, Button, DataTable, DescriptionList, Dialog, EmptyState, Field, FilterSelect, Icon, Notice, Panel, Select, Skeleton,
  StatusBadge, Tabs, TextArea, Toolbar, useToast,
} from '../../components/ui';
import { AcademicHistory } from '../academic/AcademicHistory.jsx';
import { Transcript } from '../academic/Transcript.jsx';
import { PreferencesView } from '../academic/PreferencesView.jsx';
import { reasonLabel, standingLabel, studentTypeLabel } from '../students/studentFormat.js';
import { DraftSchedule } from './DraftSchedule.jsx';
import { BachelorProjectPanel } from './BachelorProject.jsx';
import { GraduationPlanTab } from '../graduation-plans/GraduationPlanTab.jsx';
import { ExtraHoursHistoryDialog, RequestHistory } from '../requests/RequestHistory.jsx';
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
  { id: 'mandatory', label: 'Mandatory courses' },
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

  return (
    <>
      <div className="workspace-tabs">
        <Tabs
          label="Student"
          value={tab}
          onChange={(t) => setQuery({ tab: t === 'overview' ? '' : t })}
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
      {tab === 'mandatory' && <MandatoryTab student={student} />}
      {tab === 'extra' && <ExtraHoursTab student={student} terms={terms} termId={termId} />}
      {tab === 'exit' && <ExitExamTab student={student} />}
      {tab === 'graduation' && <GraduationPlanTab studentId={student.studentId} />}
      {tab === 'activity' && <ActivityTab student={student} />}
    </>
  );
}

// What each stored advising reason means, in a line an advisor can act on
const REASON_EXPLANATIONS = {
  probation: 'GPA is on probation, so the credit-hour allowance is reduced by 25% and can’t be increased.',
  failed_courses: 'Has failed courses that must be taken again (see Mandatory courses).',
  unattended_courses: 'Missed courses (FA) that must be taken again (see Mandatory courses).',
  graduation: 'Close to graduating: the remaining courses need planning.',
  transfer: 'Transferred from another program or university, so earlier courses don’t follow the standard plan.',
  other: 'Advised for another reason given by the faculty.',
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
            advising && {
              label: reasons.length > 1 ? 'Advising reasons' : 'Advising reason',
              wide: true,
              value: reasons.length ? (
                <ul className="advising-reasons">
                  {reasons.map((r) => (
                    <li key={r}>
                      <strong>{reasonLabel(r)}</strong>
                      {REASON_EXPLANATIONS[r] && <span className="text-secondary">: {REASON_EXPLANATIONS[r]}</span>}
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="text-secondary">No reason recorded</span>
              ),
            },
          ]}
        />
      </Panel>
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

function MandatoryTab({ student }) {
  const toast = useToast();
  const { data: candidates } = useLoad(
    () => api.get(`/advising/students/${student.studentId}/mandatory-candidates`).then((d) => d.mandatoryCandidates),
    [student.studentId]
  );
  const { data: removals, reload } = useLoad(() => api.get(`/mandatory-removals/students/${student.studentId}`), [student.studentId]);
  const [requesting, setRequesting] = useState(null);
  const requestOf = (code) => removals?.removalRequests.find((r) => r.courseCode === code && r.status !== 'Rejected');
  const approvedRemovals = (removals?.removalRequests ?? []).filter((r) => r.status === 'Approved');

  return (
    <div className="stack">
      <Panel padded={false} title="Mandatory candidates" description="Failed or unattended courses the student must take again.">
        <DataTable
          label="Mandatory candidates"
          rows={candidates ?? []}
          rowKey={(c) => c.courseCode}
          loading={!candidates}
          empty={{ icon: 'check', title: 'No mandatory courses', text: 'Nothing failed or unattended.' }}
          columns={[
            {
              key: 'courseCode',
              header: 'Course',
              render: (c) => (
                <span className="cell-two">
                  <strong className="tabular">{c.courseCode}</strong>
                  <span>{c.courseName}</span>
                </span>
              ),
            },
            { key: 'reason', header: 'Why', render: (c) => <Badge tone={c.reason === 'failed' ? 'danger' : 'warning'}>{c.reason}</Badge> },
            {
              key: 'last',
              header: 'Last attempt',
              render: (c) => (c.lastAttempt ? `${c.lastAttempt.season} ${c.lastAttempt.academicYear} · ${c.lastAttempt.grade}` : 'Never taken'),
            },
            {
              key: 'removal',
              header: 'Removal',
              align: 'end',
              render: (c) => {
                const r = requestOf(c.courseCode);
                if (r) return <StatusBadge status={r.status} />;
                return removals?.canRequest ? (
                  <Button size="sm" onClick={() => setRequesting(c)}>
                    Request removal
                  </Button>
                ) : (
                  '—'
                );
              },
            },
          ]}
        />
      </Panel>
      {/* Only courses whose removal the coordinator approved: they are no longer mandatory. A pending
          request shows on its course's row above; a rejected one leaves the course mandatory. */}
      {approvedRemovals.length > 0 && (
        <Panel title="Removed mandatory courses" description="Removals the coordinator approved: these courses are no longer mandatory.">
          <ul className="rows">
            {approvedRemovals.map((r) => (
              <li key={r.id} className="stack-xs">
                <span className="inline-between">
                  <span>
                    <strong className="tabular">{r.courseCode}</strong> {r.courseName} · {REMOVAL_REASONS[r.reason] ?? r.reason}
                  </span>
                  <Badge tone="success">Removed</Badge>
                </span>
                <span className="text-footnote text-secondary">
                  Requested by {r.requestedBy?.fullName ?? '—'} · approved
                  {r.decidedBy?.fullName ? ` by ${r.decidedBy.fullName}` : ''}
                  {r.decidedAt ? ` on ${formatDate(r.decidedAt)}` : ''}
                  {r.responseNote ? ` · Coordinator: ${r.responseNote}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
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
      title={`Remove ${course.courseCode} from the mandatory list?`}
      description="The coordinator decides. Approved courses leave the list and the student’s draft."
      onClose={onClose}
      submitLabel="Send request"
      onSubmit={send}
      submitting={saving}
      submitDisabled={!chosen?.applicable || details.trim().length < 10 || (reason === 'restricted_pair' && !paired)}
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

      <Field label="Explanation" hint={`${details.trim().length}/1000 · at least 10 characters`}>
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

// ---------- Extra hours (reqs 83, 95-96) ----------
function ExtraHoursTab({ student, terms, termId }) {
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
  const [asking, setAsking] = useState(false);
  const [historyOf, setHistoryOf] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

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
          isAdvisor && (
            <Button size="sm" icon="plus" onClick={() => setAsking(true)}>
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
          // The coordinator opens the full request (itemized cost, payment, decision); the Advisor its history
          onRowClick={(r) => (isAdvisor ? setHistoryOf(r.id) : navigate(`/extra-hours/${r.id}`))}
          empty={{ icon: 'hours', title: 'No requests', text: 'Extra-hours requests for this student show here.' }}
          columns={[
            // Req 84's order (this is one student, so no student column); clicking opens the details
            { key: 'advisor', header: 'Requesting Advisor', render: (r) => r.requestedBy?.fullName ?? '—' },
            { key: 'courses', header: 'Requested courses', render: (r) => r.courses.map((c) => c.courseCode).join(', ') },
            { key: 'hours', header: 'Hours', align: 'end', render: (r) => r.requestedHours },
            { key: 'cost', header: 'Itemized cost', align: 'end', render: (r) => <CostTotal cost={r.cost} /> },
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
      {historyOf && <ExtraHoursHistoryDialog requestId={historyOf} onClose={() => setHistoryOf(null)} />}
      {asking && (
        <ExtraHoursDialog
          student={student}
          terms={terms}
          termId={termId}
          onClose={() => setAsking(false)}
          onDone={() => {
            setAsking(false);
            toast.success('Extra hours requested');
            reload();
          }}
        />
      )}
    </div>
  );
}

const NEW_HOUR_PRICE = 800; // EGP per hour of a course not taken before (req 84)

// Checkboxes for courses: code, hours, and for a mandatory course whether it is a repeat
function CourseChoices({ courses, codes, onToggle, empty }) {
  if (!courses.length) return <p className="text-callout text-secondary">{empty}</p>;
  return (
    <div className="chip-group">
      {courses.map((c) => {
        const checked = codes.includes(c.courseCode);
        return (
          <label key={c.courseCode} className="chip" title={c.courseName}>
            <input type="checkbox" checked={checked} onChange={() => onToggle(c.courseCode)} />
            {checked && <Icon name="check" size={15} />}
            {c.courseCode} · {c.creditHours}h
            {c.reason && <span className="text-secondary"> · {c.isRepeated ? 'Repeated' : 'Never taken'}</span>}
          </label>
        );
      })}
    </div>
  );
}

function ExtraHoursDialog({ student, terms, termId: initialTerm, onClose, onDone }) {
  const [termId, setTermId] = useState(initialTerm ?? '');
  // The courses the student can take in the chosen term, in two lists: their mandatory courses
  // (failed, absent from the exam, or an earlier semester's course never taken; Team 2) and the
  // other courses they are eligible for (Team 3, req 70, which leaves the mandatory ones out)
  const { data: options, error: optionsError } = useLoad(
    () =>
      termId
        ? Promise.all([
            api.get('/extra-hours-requests/mandatory-courses', { studentId: student.studentId, termId }).then((d) => d.data ?? []),
            api.get(`/eligible-courses/${student.studentId}`, { termId }).then((d) => d.courses ?? []),
          ]).then(([mandatory, eligible]) => ({
            mandatory,
            other: eligible.map((c) => ({ ...c, isRepeated: false, pricePerHour: NEW_HOUR_PRICE })),
          }))
        : null,
    [termId]
  );
  const { data: catalogue } = useLoad(() => api.get('/courses').then((d) => d.courses), []);
  const [codes, setCodes] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => setCodes([]), [termId]);

  const offered = options ? [...options.mandatory, ...options.other] : [];
  const picked = offered.filter((c) => codes.includes(c.courseCode));
  const chosen = (catalogue ?? []).filter((c) => codes.includes(c.code));
  const hours = chosen.reduce((n, c) => n + c.creditHours, 0);
  // An estimate for the advisor; the server prices the request when it is sent
  const cost = picked.reduce((sum, c) => sum + c.creditHours * c.pricePerHour, 0);
  const toggle = (code) => setCodes((list) => (list.includes(code) ? list.filter((x) => x !== code) : [...list, code]));

  async function send() {
    setSaving(true);
    setError('');
    try {
      await api.post('/extra-hours-requests', { studentId: student.studentId, termId, courses: chosen.map((c) => c._id), requestedHours: hours });
      onDone();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title="Request extra hours"
      description="Pick the courses to take above the allowance. The coordinator approves; the student pays."
      onClose={onClose}
      submitLabel={hours ? `Request ${hours} hours` : 'Request'}
      onSubmit={send}
      submitting={saving}
      submitDisabled={!codes.length || !termId}
    >
      {error && <Notice tone="danger">{error}</Notice>}
      <Field label="Term">
        <Select value={termId} onChange={(e) => setTermId(e.target.value)}>
          <option value="">Choose a term…</option>
          {(terms ?? []).map((t) => (
            <option key={t._id} value={t._id}>
              {t.name}
            </option>
          ))}
        </Select>
      </Field>
      {optionsError && <Notice tone="danger">{optionsError.message}</Notice>}
      {termId && !options && !optionsError && <Skeleton width="60%" />}
      {options && (
        <>
          <Field label="Mandatory courses" hint="Failed, missed or skipped earlier, and offered this term. Repeated hours cost EGP 1,000, new ones EGP 800.">
            <CourseChoices courses={options.mandatory} codes={codes} onToggle={toggle} empty="No mandatory course is offered in this term." />
          </Field>
          <Field label="Other courses" hint="Courses the student is eligible for in this term (EGP 800 per hour).">
            <CourseChoices courses={options.other} codes={codes} onToggle={toggle} empty="No other eligible course in this term." />
          </Field>
          {picked.length > 0 && (
            <p className="text-callout">
              <strong className="tabular">{hours} hours</strong> · estimated cost <strong className="tabular">{formatMoney(cost * 100)}</strong>
            </p>
          )}
        </>
      )}
    </Dialog>
  );
}

// ---------- Exit exam (reqs 108-109) ----------
const EXIT_REASONS = [
  { value: 'not_offered', label: 'The course is not offered in the next Winter, Spring or Summer term' },
  { value: 'no_valid_placement', label: 'No valid placement remains in the next Winter, Spring or Summer term' },
  { value: 'other', label: 'Another reason (explain below)' },
];

function ExitExamTab({ student }) {
  const { user } = useSession();
  const toast = useToast();
  const navigate = useNavigate();
  const isAdvisor = user.role === 'advisor';
  // Advisors see their own students' requests; coordinators search all of them by this student's ID
  const { data: rows, error, reload } = useLoad(
    () =>
      (isAdvisor ? api.get('/exit-exam-requests/mine') : api.get('/exit-exam-requests', { studentId: student.studentId, limit: 100 }))
        .then((d) => (d.data ?? []).filter((r) => r.student?.studentId === student.studentId)),
    [student.studentId, isAdvisor]
  );
  const [asking, setAsking] = useState(false);
  const [open, setOpen] = useState(null);

  return (
    <div className="stack">
      {error && <Notice tone="danger">{error.message}</Notice>}
      <Panel
        padded={false}
        title="Exit-exam requests"
        description="When the student's one remaining failed course cannot be placed before graduation, an approved exit exam can cover it in the graduation plan."
        actions={
          isAdvisor && (
            <Button size="sm" icon="plus" onClick={() => setAsking(true)}>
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
          onRowClick={(r) => (isAdvisor ? setOpen(r) : navigate(`/exit-exams/${r.id}`))}
          empty={{ icon: 'requests', title: 'No requests', text: 'Exit-exam requests for this student show here.' }}
          columns={[
            {
              key: 'course',
              header: 'Course',
              render: (r) => (
                <span className="cell-two">
                  <strong className="tabular">{r.course.courseCode}</strong>
                  <span>{r.course.courseName}</span>
                </span>
              ),
            },
            { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status ?? r.decision} /> },
            { key: 'submittedAt', header: 'Sent', render: (r) => formatDate(r.submittedAt) },
          ]}
        />
      </Panel>
      {open && (
        <Dialog open title={`Exit exam in ${open.course.courseCode}`} description={`Status: ${open.status}`} onClose={() => setOpen(null)} cancelLabel="Close">
          <p className="text-callout">
            <span className="text-secondary">Why: </span>
            {open.reasonLabel}. {open.explanation}
          </p>
          {open.coordinatorResponse && (
            <p className="text-callout">
              <span className="text-secondary">Coordinator’s response: </span>
              {open.coordinatorResponse.note}
            </p>
          )}
          <RequestHistory entries={open.history} />
        </Dialog>
      )}
      {asking && (
        <ExitExamDialog
          student={student}
          onClose={() => setAsking(false)}
          onDone={() => {
            setAsking(false);
            toast.success('Exit exam requested');
            reload();
          }}
        />
      )}
    </div>
  );
}

function ExitExamDialog({ student, onClose, onDone }) {
  // The student's failed courses (Team 5's academic history); the server checks there is exactly one left
  const { data: failed, error: loadError } = useLoad(
    () => api.get(`/academic-records/${student.studentId}/history`).then((d) => d.failedCourses ?? []),
    [student.studentId]
  );
  const { data: catalogue } = useLoad(() => api.get('/courses').then((d) => d.courses), []);
  const [code, setCode] = useState('');
  const [reason, setReason] = useState('not_offered');
  const [explanation, setExplanation] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const course = (catalogue ?? []).find((c) => c.code === code);

  useEffect(() => {
    if (failed?.length === 1) setCode(failed[0].courseCode);
  }, [failed]);

  async function send() {
    setSaving(true);
    setError('');
    try {
      await api.post('/exit-exam-requests', { studentId: student.studentId, courseId: course._id, reason, explanation: explanation.trim() });
      onDone();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title="Request an exit exam"
      description="For the student's one remaining failed course, when it cannot be placed in the next Winter, Spring or Summer term."
      onClose={onClose}
      submitLabel="Request exit exam"
      onSubmit={send}
      submitting={saving}
      submitDisabled={!course || !explanation.trim()}
    >
      {(error || loadError) && <Notice tone="danger">{error || loadError.message}</Notice>}
      {failed?.length === 0 && <Notice tone="warning">This student has no failed course, so an exit exam is not possible.</Notice>}
      {failed && failed.length > 1 && (
        <Notice tone="warning">
          This student has {failed.length} failed courses. An exit exam is only possible when exactly one remains (one being retaken this term does not count).
        </Notice>
      )}
      <Field label="Failed course">
        <Select value={code} onChange={(e) => setCode(e.target.value)} disabled={!failed?.length}>
          <option value="">Choose the course…</option>
          {(failed ?? []).map((c) => (
            <option key={c.courseCode} value={c.courseCode}>
              {c.courseCode} · {c.courseName} ({c.grade})
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Why it cannot be placed">
        <Select value={reason} onChange={(e) => setReason(e.target.value)}>
          {EXIT_REASONS.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Explanation" hint={`${explanation.length}/1000`}>
        <TextArea value={explanation} maxLength={1000} rows={3} onChange={(e) => setExplanation(e.target.value)} />
      </Field>
    </Dialog>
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
