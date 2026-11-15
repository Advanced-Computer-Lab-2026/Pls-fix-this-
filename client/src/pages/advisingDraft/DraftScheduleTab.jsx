// Team 4, reqs 62, 71-74, 80: the "Draft schedule" tab of an advising student's details page
// (docs/UI_PLAN_ADVISING_DRAFT.md). The student's own advisor or a coordinator creates the draft (62),
// adds and removes courses (71, 72), watches the hours (73), saves and comes back (74) and marks it
// Ready for Student Review (80). Anyone else sees the student's schedule read-only, if there is one.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { useSession } from '../../session/SessionContext.jsx';
import { Button, ConfirmDialog, Spinner, StatusBadge, useToast } from '../../components/ui';
import { TermPicker } from '../../components/schedule/TermPicker.jsx';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import { ScheduleView } from '../schedule/ScheduleView.jsx';
import { PreferencesView } from '../preferences/PreferencesView.jsx';
// Team 3, req 76: assigning a course's lecture, tutorial and lab slots
import { CourseSlots } from '../eligibleCourses/CourseSlots.jsx';
import { canBuildDraft, isEditable, isFutureTerm, leftToDo, savedAt } from './draftRules.js';
import { HoursCard } from './HoursCard.jsx';
import { DraftCourseList } from './DraftCourseList.jsx';
import { AddCoursePicker } from './AddCoursePicker.jsx';
import { ReadinessPanel } from './ReadinessPanel.jsx';
import '../preferences/preferences.css';
import './draftSchedule.css';

// Req 74 "open where I was": the last term opened for each student, in this browser only
const termKey = (student) => `draft-schedule-term:${student.id}`;
function rememberedTerm(student) {
  try {
    return window.localStorage.getItem(termKey(student));
  } catch {
    return null;
  }
}
function rememberTerm(student, termId) {
  try {
    window.localStorage.setItem(termKey(student), termId);
  } catch {
    // private window or blocked storage: the default term is used next time
  }
}

// student: the advising student as the details page loads it ({ id, studentId, fullName, major,
// currentSemester, assignedAdvisor })
export function DraftScheduleTab({ student, testId = 'draft' }) {
  const { user } = useSession();
  const toast = useToast();
  const [query, setQuery] = useQueryState();
  const termId = query.termId;
  const [terms, setTerms] = useState([]);
  const termName = terms.find((t) => t._id === termId)?.name ?? '';
  const canBuild = canBuildDraft(user, student);

  // Open the term this student was last looked at in (before the term picker picks its default)
  useEffect(() => {
    if (termId) return;
    const remembered = rememberedTerm(student);
    if (remembered) setQuery({ termId: remembered });
    // only when the tab opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (termId) rememberTerm(student, termId);
  }, [student, termId]);

  return (
    <div className="stack draft-tab" data-testid={testId}>
      <div className="draft-toolbar">
        <TermPicker label="Term" filter={isFutureTerm} onLoaded={setTerms} testId={`${testId}-term`} />
      </div>

      {termId && <PreferencesBox student={student} termId={termId} testId={`${testId}-prefs`} />}

      {termId && canBuild && (
        <DraftBuilder key={termId} student={student} termId={termId} termName={termName} role={user.role} toast={toast} testId={testId} />
      )}
      {termId && !canBuild && <ReadOnlySchedule student={student} termId={termId} testId={testId} />}
    </div>
  );
}

// Req 62: the student's preferences, in a collapsible box, open by default (closed when there are none)
function PreferencesBox({ student, termId, testId }) {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setResult(null);
    setError('');
    api
      .get(`/schedule-preferences/students/${student.studentId}/terms/${termId}`)
      .then((data) => !cancelled && setResult(data))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [student.studentId, termId]);

  const none = result && !result.preferences;
  return (
    <details className="panel draft-prefs" open={!none} key={none ? 'none' : 'some'} data-testid={testId}>
      <summary>
        <strong>Student preferences</strong>
        {result?.preferences?.updatedAt && (
          <span className="muted"> · updated {savedAt(result.preferences.updatedAt)}</span>
        )}
        {none && <span className="muted"> · none submitted</span>}
      </summary>
      <div className="draft-prefs-body">
        {error && <p className="notice notice-danger">{error}</p>}
        {!error && !result && <Spinner label="Loading preferences" />}
        {none && <p className="muted">{result.message}</p>}
        {result?.preferences && <PreferencesView preferences={result.preferences} testId={`${testId}-view`} />}
      </div>
    </details>
  );
}

// Not the student's advisor: no Create, but the student's schedule for the term if they have one (req 31)
function ReadOnlySchedule({ student, termId, testId }) {
  const [schedule, setSchedule] = useState(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let cancelled = false;
    setSchedule(null);
    setMessage('');
    api
      .get(`/students/${student.id}/schedule`, { termId })
      .then((data) => !cancelled && setSchedule(data.schedule))
      .catch((err) => !cancelled && setMessage(err.status === 404 ? 'No schedule yet for this term.' : err.message));
    return () => {
      cancelled = true;
    };
  }, [student.id, termId]);

  if (message) return <p className="muted" data-testid={`${testId}-readonly-empty`}>{message}</p>;
  if (!schedule) return <Spinner label="Loading schedule" />;
  return (
    <div className="stack" data-testid={`${testId}-readonly`}>
      <p className="muted">
        Only {student.assignedAdvisor?.fullName ?? "the student's advisor"} or a coordinator can change this schedule.
      </p>
      <ScheduleView schedule={schedule} testId={`${testId}-readonly`} />
    </div>
  );
}

// The own advisor's or coordinator's view: create (62), build (71-73), save (74), mark ready (80)
function DraftBuilder({ student, termId, termName, role, toast, testId }) {
  const [draft, setDraft] = useState(null); // GET .../draft-schedule: { schedule, hours, preferences }
  const [state, setState] = useState('loading'); // loading | none | loaded | error
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [mandatoryCodes, setMandatoryCodes] = useState([]);

  const [confirmCreate, setConfirmCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [assigning, setAssigning] = useState(null); // course code whose slots are being picked
  const [saveState, setSaveState] = useState('idle'); // idle | saving | saved
  const [confirmReady, setConfirmReady] = useState(false);
  const [marking, setMarking] = useState(false);
  const [readiness, setReadiness] = useState(null); // { blocking, warnings } for the issues panel
  const [issuesShown, setIssuesShown] = useState(false); // hidden panels keep their result for "Show issues"
  const [readyWarnings, setReadyWarnings] = useState([]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  // Req 74 Resume: the draft with its courses, slots, hours and preferences (404 = none yet)
  useEffect(() => {
    let cancelled = false;
    api
      .get(`/students/${student.id}/draft-schedule`, { termId })
      .then((data) => {
        if (cancelled) return;
        setDraft(data);
        setState('loaded');
      })
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 404) {
          setDraft(null);
          setState('none');
        } else {
          setError(err.message);
          setState('error');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [student.id, termId, reloadKey]);

  // Team 5's mandatory list, for "What's left to do"
  useEffect(() => {
    let cancelled = false;
    api
      .get(`/advising/students/${student.studentId}/mandatory-candidates`)
      .then((data) => !cancelled && setMandatoryCodes((data.mandatoryCandidates ?? []).map((c) => c.courseCode)))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [student.studentId, reloadKey]);

  // Req 62: create the empty draft
  async function create() {
    setCreating(true);
    try {
      await api.post(`/students/${student.id}/draft-schedule`, { termId });
      toast.success(`Draft created for ${termName}`);
      setConfirmCreate(false);
      reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCreating(false);
    }
  }

  // Req 74: save, with feedback on the button, a toast and the new "last saved" line
  async function save() {
    setSaveState('saving');
    try {
      const result = await api.post(`/students/${student.id}/draft-schedule/save`, { termId });
      setDraft((d) => ({ ...d, schedule: { ...d.schedule, lastSavedAt: result.lastSavedAt, lastSavedBy: result.lastSavedBy } }));
      toast.success('Draft saved');
      setSaveState('saved');
      setTimeout(() => setSaveState('idle'), 3000);
    } catch (err) {
      toast.error(err.message);
      setSaveState('idle');
    }
  }

  // Req 80: the issues as a list (read-only, never marks anything). show: open the panel too;
  // without it a hidden panel stays hidden and only its result is refreshed.
  async function checkIssues({ show = true } = {}) {
    try {
      setReadiness(await api.get(`/students/${student.id}/draft-schedule/readiness`, { termId }));
      if (show) setIssuesShown(true);
    } catch (err) {
      toast.error(err.message);
    }
  }

  // Req 80: mark ready; refused -> the issues panel
  async function markReady() {
    setMarking(true);
    try {
      const result = await api.post(`/students/${student.id}/draft-schedule/ready`, { termId });
      toast.success('Marked Ready for Student Review · student notified');
      setReadyWarnings(result.warnings ?? []);
      setReadiness(null);
      setIssuesShown(false);
      setConfirmReady(false);
      reload();
    } catch (err) {
      setConfirmReady(false);
      if (err.status === 409 && /can't be marked Ready/.test(err.message)) {
        toast.error("Can't mark ready yet: see the issues");
        await checkIssues();
      } else {
        toast.error(err.message);
      }
    } finally {
      setMarking(false);
    }
  }

  // After any change the old issues are out of date: refresh them (open or hidden, it stays as it is)
  const changed = reload;
  useEffect(() => {
    if (readiness && reloadKey) checkIssues({ show: false });
    // only when the draft reloads; checkIssues and readiness are read as they are then
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  if (state === 'loading') return <Spinner label="Loading draft" />;
  if (state === 'error') return <p role="alert" className="notice notice-danger" data-testid={`${testId}-error`}>{error}</p>;

  if (state === 'none') {
    return (
      <div className="panel empty-state" data-testid={`${testId}-none`}>
        <p><strong>No draft yet for {termName}.</strong></p>
        <p className="muted">Create an empty draft, then add the student's courses. It stays hidden from the student until you mark it ready.</p>
        <Button onClick={() => setConfirmCreate(true)} testId={`${testId}-create`}>
          Create draft
        </Button>
        <ConfirmDialog
          open={confirmCreate}
          title="Create draft schedule?"
          message={
            <div className="stack">
              <span>Student: <strong>{student.fullName}</strong> ({student.studentId})</span>
              <span>Term: <strong>{termName}</strong></span>
              <span>The draft stays hidden from the student until it is marked Ready for Student Review.</span>
            </div>
          }
          confirmLabel="Create draft"
          loading={creating}
          onConfirm={create}
          onCancel={() => setConfirmCreate(false)}
          testId={`${testId}-create-dialog`}
        />
      </div>
    );
  }

  const { schedule, hours } = draft;
  const editable = isEditable(schedule);
  const courses = schedule.courses ?? [];
  const todo = leftToDo(courses, hours, mandatoryCodes);
  const by = schedule.lastSavedBy;

  return (
    <div className="stack" data-testid={`${testId}-builder`}>
      <header className="draft-head">
        <div>
          <h2 className="draft-title">
            {schedule.status === 'Draft' ? 'Draft' : schedule.status} · {termName}{' '}
            {!editable && <StatusBadge status={schedule.status} testId={`${testId}-status`} />}
          </h2>
          <p className="muted" data-testid={`${testId}-last-saved`}>
            {schedule.lastSavedAt ? `Last saved by ${by?.fullName ?? 'someone'} at ${savedAt(schedule.lastSavedAt)}` : 'Not saved yet'}
          </p>
          {editable && <p className="muted draft-hint">Changes are saved automatically.</p>}
        </div>
        {editable && (
          <div className="row">
            <Button variant="secondary" onClick={save} loading={saveState === 'saving'} testId={`${testId}-save`}>
              {saveState === 'saved' ? '✓ Saved' : saveState === 'saving' ? 'Saving…' : 'Save draft'}
            </Button>
            <Button onClick={() => setConfirmReady(true)} testId={`${testId}-ready`}>
              Mark ready
            </Button>
          </div>
        )}
      </header>

      {hours?.overLimit && (
        <p role="alert" className="notice notice-warning" data-testid={`${testId}-over-limit`}>
          {hours.warning}
        </p>
      )}

      {readiness && issuesShown && (
        <ReadinessPanel
          readiness={readiness}
          draftCodes={courses.map((c) => c.courseCode)}
          editable={editable}
          onAssign={setAssigning}
          onClose={() => setIssuesShown(false)}
          testId={`${testId}-issues`}
        />
      )}

      {!editable && readyWarnings.length > 0 && (
        <p className="notice" data-testid={`${testId}-warnings`}>
          {readyWarnings.map((w) => w.message).join(' · ')}
        </p>
      )}

      {editable && (
        <ul className="draft-todo" aria-label="What's left to do" data-testid={`${testId}-todo`}>
          <li className={todo.withoutSlots ? 'draft-todo-open' : ''}>
            {todo.withoutSlots ? `${todo.withoutSlots} course(s) have no slots yet` : 'Every course has slots'}
          </li>
          <li className={todo.overBy ? 'draft-todo-open' : ''}>
            {todo.overBy ? `Over the limit by ${todo.overBy} h` : 'Within the credit-hour limit'}
          </li>
          <li className={todo.missingMandatory ? 'draft-todo-open' : ''}>
            {todo.missingMandatory ? `Mandatory courses: ${todo.missingMandatory} missing` : 'All mandatory courses are in'}
          </li>
          <li>
            {/* After the panel is hidden this reopens it (refreshed); it never marks the draft ready */}
            <Button size="sm" variant="secondary" onClick={() => checkIssues()} testId={`${testId}-check`}>
              {readiness && !issuesShown
                ? `Show issues (${readiness.blocking.length})`
                : 'Check issues'}
            </Button>
          </li>
        </ul>
      )}

      <div className="draft-grid">
        <section className="panel stack" aria-label="Courses">
          <div className="draft-section-head">
            <h3>Courses</h3>
            {editable && (
              <Button size="sm" onClick={() => setPickerOpen(true)} testId={`${testId}-add-course`}>
                Add course
              </Button>
            )}
          </div>
          <DraftCourseList
            student={student}
            termId={termId}
            courses={courses}
            editable={editable}
            role={role}
            onChanged={changed}
            onAssign={setAssigning}
            testId={`${testId}-courses`}
          />
          {assigning && (
            <CourseSlots
              studentId={student.studentId}
              termId={termId}
              courseCode={assigning}
              onClose={() => {
                setAssigning(null);
                changed();
              }}
              testId={`${testId}-slots`}
            />
          )}
        </section>
        <HoursCard hours={hours} testId={`${testId}-hours`} />
      </div>

      <section className="panel stack" aria-label="Weekly schedule">
        <h3>Weekly schedule</h3>
        <WeeklySchedule slots={schedule.slots} testId={`${testId}-week`} />
      </section>

      <AddCoursePicker
        open={pickerOpen}
        student={student}
        termId={termId}
        termName={termName}
        draft={{ courses, hours }}
        onAdded={(result) => {
          // the picker stays open: its rows and remaining hours follow the new list right away
          setDraft((d) => ({
            ...d,
            hours: result.hours,
            schedule: { ...d.schedule, courses: result.courses.map((c) => ({ ...c, slots: d.schedule.courses.find((o) => o.courseCode === c.courseCode)?.slots ?? [] })) },
          }));
        }}
        onClose={() => {
          setPickerOpen(false);
          changed();
        }}
        testId={`${testId}-picker`}
      />

      <ConfirmDialog
        open={confirmReady}
        title="Mark ready for student review?"
        message={`${student.fullName} will be able to see this schedule and request slot changes before the advising deadline. You can't edit it unless it is reopened.`}
        confirmLabel="Mark ready"
        loading={marking}
        onConfirm={markReady}
        onCancel={() => setConfirmReady(false)}
        testId={`${testId}-ready-dialog`}
      />
    </div>
  );
}
