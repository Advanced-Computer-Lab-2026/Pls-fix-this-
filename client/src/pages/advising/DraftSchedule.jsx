// The draft-schedule workspace for one advising student and term (Teams 3 and 4, Sprint 2):
//   req 62  create the draft (after a confirmation), with the student's preferences above it
//   req 71  add an eligible, non-mandatory course to the draft's course list (picker dialog)
//   req 72  remove a non-mandatory course (its slots, if any, are released with it)
//   req 73  the credit-hour summary: selected, allowed, extra, remaining (negative when over)
//   req 74  save the draft and come back to it (last saved, what's left to do)
//   req 75-78  a course's lecture, tutorial and lab groups with live seats and clashes (Team 3)
//   req 79/80  every issue (Team 3's validation + the course list and hours), then Mark ready
//   req 81-82  process a schedule that's ready, reopen a processed one with a reason
// Only the student's own advisor or a coordinator builds it; anyone else sees the schedule read-only.
// Used by the advisor's advising details and the coordinator's student details.
import { useMemo, useState } from 'react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { useSession } from '../../session/SessionContext.jsx';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import {
  Badge, Button, Dialog, EmptyState, Field, FilterSelect, Icon, Input, Notice, Panel, Skeleton, StatusBadge, TextArea, Toolbar,
  useToast,
} from '../../components/ui';
import { PreferencesView } from '../academic/PreferencesView.jsx';
import {
  EDITABLE_STATUSES, canBuildDraft, courseBadge, hoursBar, leftToDo, matchesSearch, pickerRow, savedAt, slotGroups, slotSummary,
} from './draftRules.js';
import './advising.css';

const meetingText = (m) => `${m.day} ${m.startTime}–${m.endTime}${m.room ? ` · ${m.room}` : ''}`;
const PROGRESSION = {
  earlier: { label: 'Earlier semester', tone: 'accent' },
  current: { label: 'This semester', tone: 'success' },
  noFixedSemester: { label: 'Any semester', tone: 'neutral' },
  future: { label: 'Later semester', tone: 'warning' },
};

export function DraftSchedule({ student, terms, termId, onTermChange }) {
  const { user } = useSession();
  const toast = useToast();
  const [, setQuery] = useQueryState();
  const sid = student.studentId; // university ID, for Team 3's and Team 5's routes
  const canBuild = canBuildDraft(user, student);

  // The draft with its courses (each with its slots), hours and preferences (req 74 Resume); null = none yet
  const { data: draft, loading: draftLoading, error: draftError, reload: reloadDraft, setData: setDraft } = useLoad(
    () =>
      termId && canBuild
        ? api.get(`/students/${student.id}/draft-schedule`, { termId }).catch((e) => {
            if (e.status === 404) return null;
            throw e;
          })
        : null,
    [student.id, termId, canBuild]
  );
  // Not the student's advisor: the student's schedule read-only (req 31)
  const { data: viewSchedule, loading: viewLoading } = useLoad(
    () =>
      termId && !canBuild
        ? api.get(`/students/${student.id}/schedule`, { termId }).then((d) => d.schedule).catch((e) => {
            if (e.status === 404) return null;
            throw e;
          })
        : null,
    [student.id, termId, canBuild]
  );
  // Req 80: every issue Mark ready would find (Team 3's validation + course list + hours), as a list
  const { data: readiness, reload: reloadReadiness } = useLoad(
    () => (termId && canBuild && draft ? api.get(`/students/${student.id}/draft-schedule/readiness`, { termId }).catch(() => null) : null),
    [student.id, termId, canBuild, draft]
  );
  const { data: mandatory } = useLoad(
    () => (canBuild ? api.get(`/advising/students/${sid}/mandatory-candidates`).then((d) => d.mandatoryCandidates).catch(() => []) : null),
    [sid, canBuild]
  );
  const { data: prefs } = useLoad(
    () => (termId ? api.get(`/schedule-preferences/students/${sid}/terms/${termId}`).catch(() => null) : null),
    [sid, termId]
  );

  const [prefsOpen, setPrefsOpen] = useState(null); // null: open unless there are none
  const [confirming, setConfirming] = useState(''); // 'create' | 'ready'
  const [acting, setActing] = useState(''); // 'create' | 'save' | 'saved' | 'ready' | 'process' | 'remove'
  const [pickerOpen, setPickerOpen] = useState(false);
  const [picking, setPicking] = useState(null); // course code whose slots are open (Team 3)
  const [removing, setRemoving] = useState(null); // the course asked about (req 72)
  const [droppingGroup, setDroppingGroup] = useState(null); // req 78: { course, group } asked about
  const [reopenOpen, setReopenOpen] = useState(false);
  const [error, setError] = useState('');

  const schedule = draft?.schedule;
  const hours = draft?.hours;
  const courses = schedule?.courses ?? [];
  const editable = schedule && EDITABLE_STATUSES.includes(schedule.status);
  const mandatoryCodes = (mandatory ?? []).map((m) => m.courseCode);
  const todo = leftToDo(courses, hours, mandatoryCodes);
  const termName = (terms ?? []).find((t) => t._id === termId)?.name ?? 'this term';

  // Runs an action; errors show in the notice at the top
  async function run(kind, action) {
    setActing(kind);
    setError('');
    try {
      return await action();
    } catch (e) {
      setError(e.message);
      return undefined;
    } finally {
      setActing((current) => (current === kind ? '' : current));
    }
  }

  // Req 62
  const createDraft = () =>
    run('create', async () => {
      await api.post(`/students/${student.id}/draft-schedule`, { termId });
      setConfirming('');
      toast.success(`Draft created for ${termName}`);
      reloadDraft();
    });

  // Req 74: saved with a timestamp; the button says "Saved" for a moment
  const save = () =>
    run('save', async () => {
      const result = await api.post(`/students/${student.id}/draft-schedule/save`, { termId });
      setDraft((d) => ({ ...d, schedule: { ...d.schedule, lastSavedAt: result.lastSavedAt, lastSavedBy: result.lastSavedBy } }));
      toast.success('Draft saved');
      setActing('saved');
      setTimeout(() => setActing((current) => (current === 'saved' ? '' : current)), 3000);
    });

  // Req 80: refused -> the issues panel (always on screen) is refreshed
  const markReady = () =>
    run('ready', async () => {
      setConfirming('');
      try {
        await api.post(`/students/${student.id}/draft-schedule/ready`, { termId });
        toast.success('Marked Ready for Student Review · student notified');
        reloadDraft();
      } catch (e) {
        if (e.status === 409 && /can't be marked Ready/.test(e.message)) {
          toast.error("Can't mark ready yet: see the issues");
          reloadReadiness();
          return;
        }
        throw e;
      }
    });

  // Req 78 (Team 3): take one group (e.g. the lab) out; its seat is given back and the course stays
  const dropGroup = () =>
    run('drop', async () => {
      const { course, group } = droppingGroup;
      const result = await api.post(`/eligible-courses/${sid}/assignments/remove`, {
        termId, courseCode: course.courseCode, slotIds: group.slotIds,
      });
      // the server's warning says which part is now missing, e.g. "CSEN 601 now has Lecture 1 but no Tutorial"
      const missing = result.warnings?.[0];
      toast.success(`${group.key} removed from ${course.courseCode} · seat given back${missing ? `. ${missing}` : ''}`);
      setDroppingGroup(null);
      reloadDraft();
    });

  // Req 72
  const removeCourse = () =>
    run('remove', async () => {
      const result = await api.del(`/students/${student.id}/draft-schedule/courses/${removing.courseId}`, { termId });
      const released = result.removed?.releasedSlots ?? 0;
      toast.success(`${removing.courseCode} removed${released ? ` · ${released} seat${released === 1 ? '' : 's'} released` : ''}`);
      setRemoving(null);
      reloadDraft();
    });

  // Req 81 (teammate)
  const process = () =>
    run('process', async () => {
      await api.patch(`/schedules/${schedule.scheduleId}/process`);
      toast.success('Schedule processed');
      reloadDraft();
    });

  const status = schedule?.status ?? viewSchedule?.status;
  const termPicker = (
    <Toolbar>
      <FilterSelect
        label="Term"
        anyLabel={terms ? 'Choose a term' : 'Loading…'}
        value={termId ?? ''}
        onChange={onTermChange}
        options={(terms ?? []).filter((t) => t.phase !== 'ended').map((t) => ({ value: t._id, label: t.name }))}
      />
      {status && (
        <span className="inline toolbar-end">
          <StatusBadge status={status} />
          {canBuild && editable && (
            <>
              <Button onClick={save} loading={acting === 'save'} icon={acting === 'saved' ? 'check' : undefined}>
                {acting === 'saved' ? 'Saved' : 'Save draft'}
              </Button>
              <Button variant="success" onClick={() => setConfirming('ready')} loading={acting === 'ready'}>
                Mark ready
              </Button>
            </>
          )}
          {canBuild && status === 'Ready for Student Review' && (
            <Button variant="success" onClick={process} loading={acting === 'process'}>
              Process schedule
            </Button>
          )}
          {canBuild && status === 'Processed' && <Button onClick={() => setReopenOpen(true)}>Reopen with a reason</Button>}
        </span>
      )}
    </Toolbar>
  );

  // Req 62: the student's preferences, folded away only when there are none (or the advisor folds them)
  const noPrefs = prefs && !prefs.preferences;
  const showPrefs = prefsOpen ?? !noPrefs;
  const preferencesPanel = prefs && (
    <Panel
      title="Student’s preferences"
      description={noPrefs ? 'None submitted for this term.' : 'Considered while building; never required.'}
      actions={
        !noPrefs && (
          <Button size="sm" variant="plain" onClick={() => setPrefsOpen(!showPrefs)}>
            {showPrefs ? 'Hide' : 'Show'}
          </Button>
        )
      }
    >
      {showPrefs && <PreferencesView preferences={prefs.preferences} message={prefs.message} />}
    </Panel>
  );

  if (!termId) {
    return (
      <Panel padded={false}>
        {termPicker}
        <EmptyState icon="terms" title="Choose a term">
          A draft belongs to one academic term.
        </EmptyState>
      </Panel>
    );
  }

  // ---------- not the student's advisor: read-only ----------
  if (!canBuild) {
    return (
      <div className="stack">
        <Notice tone="info">
          Only {student.assignedAdvisor?.fullName ?? 'the student’s advisor'} or a coordinator can change this schedule.
        </Notice>
        <Panel padded={false}>
          {termPicker}
          <div className="panel-body">
            {viewLoading ? (
              <Skeleton width="100%" height="16rem" />
            ) : viewSchedule ? (
              <WeeklySchedule slots={viewSchedule.slots} />
            ) : (
              <EmptyState icon="templates" title="No schedule for this term yet" />
            )}
          </div>
        </Panel>
      </div>
    );
  }

  if (draftLoading && draft === null) {
    return (
      <Panel padded={false}>
        {termPicker}
        <div className="panel-body">
          <Skeleton width="100%" height="16rem" />
        </div>
      </Panel>
    );
  }

  // ---------- req 62: no draft yet ----------
  if (!schedule) {
    return (
      <div className="stack">
        {(error || draftError) && <Notice tone="danger">{error || draftError.message}</Notice>}
        {preferencesPanel}
        <Panel padded={false}>
          {termPicker}
          <EmptyState
            icon="templates"
            title={`No draft for ${termName} yet`}
            action={
              <Button variant="primary" icon="plus" onClick={() => setConfirming('create')}>
                Create draft
              </Button>
            }
          >
            Start an empty draft, then add the student’s courses. It stays hidden from the student until you mark it ready.
          </EmptyState>
        </Panel>
        <Dialog
          open={confirming === 'create'}
          title="Create draft schedule?"
          description="The draft stays hidden from the student until it’s marked Ready for Student Review."
          onClose={() => setConfirming('')}
          submitLabel="Create draft"
          onSubmit={createDraft}
          submitting={acting === 'create'}
        >
          <p className="text-callout">
            Student: <strong>{student.fullName}</strong> <span className="tabular text-secondary">({sid})</span>
          </p>
          <p className="text-callout">
            Term: <strong>{termName}</strong>
          </p>
        </Dialog>
      </div>
    );
  }

  // ---------- the draft ----------
  const by = schedule.lastSavedBy;
  const blocking = readiness?.blocking ?? [];
  const warnings = readiness?.warnings ?? [];
  const bar = hoursBar(hours);

  return (
    <div className="stack">
      {(error || draftError) && <Notice tone="danger">{error || draftError.message}</Notice>}
      {!editable && (
        <Notice tone="info" title={`This schedule is ${schedule.status}`}>
          {schedule.status === 'Processed'
            ? 'Reopen it to change courses again.'
            : 'Courses can only be changed while it’s a Draft or Reopened. Slot-change requests are answered from Slot-change requests.'}
        </Notice>
      )}
      {hours?.overLimit && (
        <Notice tone="warning" title="Over the credit-hour limit">
          {hours.warning}
        </Notice>
      )}

      {preferencesPanel}

      <Panel padded={false}>
        {termPicker}
        <div className="panel-body stack-sm">
          <p className="text-footnote text-secondary">
            {schedule.lastSavedAt ? `Last saved by ${by?.fullName ?? 'someone'} at ${savedAt(schedule.lastSavedAt)}` : 'Not saved yet'}
            {editable && ' · Changes are saved automatically.'}
          </p>
          {editable && (
            <ul className="draft-todo" aria-label="What’s left to do">
              <li className={todo.withoutSlots ? 'is-open' : ''}>
                <Icon name={todo.withoutSlots ? 'alert' : 'check'} size={14} />
                {todo.withoutSlots ? `${todo.withoutSlots} course${todo.withoutSlots === 1 ? ' has' : 's have'} no slots yet` : 'Every course has slots'}
              </li>
              <li className={todo.overBy ? 'is-open' : ''}>
                <Icon name={todo.overBy ? 'alert' : 'check'} size={14} />
                {todo.overBy ? `Over the limit by ${todo.overBy} h` : 'Within the credit-hour limit'}
              </li>
              <li className={todo.missingMandatory ? 'is-open' : ''}>
                <Icon name={todo.missingMandatory ? 'alert' : 'check'} size={14} />
                {todo.missingMandatory ? `${todo.missingMandatory} mandatory course${todo.missingMandatory === 1 ? '' : 's'} missing` : 'All mandatory courses are in'}
              </li>
            </ul>
          )}
          <WeeklySchedule slots={schedule.slots} emptyText="No slots yet. Add courses, then assign their slots." />
        </div>
      </Panel>

      <div className="split">
        <Panel
          padded={false}
          title="Courses"
          description="The courses this student will take; assign each one’s lecture, tutorial and lab."
          actions={
            editable && (
              <Button size="sm" variant="primary" icon="plus" onClick={() => setPickerOpen(true)}>
                Add course
              </Button>
            )
          }
        >
          {courses.length === 0 ? (
            <EmptyState icon="courses" title="No courses yet">
              {editable ? 'Start with the student’s mandatory courses, then add the others.' : null}
            </EmptyState>
          ) : (
            <ul className="draft-courses">
              {courses.map((c) => {
                const badge = courseBadge(c);
                const hasSlots = c.slots?.length > 0;
                return (
                  <li key={c.courseId} className={`draft-course${hasSlots ? ' is-added' : ''}`} data-code={c.courseCode}>
                    <span className="draft-course-mark" aria-hidden="true">
                      {hasSlots && <Icon name="check" size={14} strokeWidth={2.5} />}
                    </span>
                    <span className="cell-two">
                      <span>
                        <strong className="tabular">{c.courseCode}</strong> {c.courseName}
                      </span>
                      <span className="inline">
                        {c.creditHours} credit hours
                        {badge && <Badge tone={c.mandatory ? 'danger' : badge.tone === 'info' ? 'accent' : badge.tone}>{badge.label}</Badge>}
                        {!hasSlots && <span className="draft-course-missing">No slots yet</span>}
                      </span>
                      {/* Reqs 75-78: the groups assigned so far, each with its meetings; one can be removed alone */}
                      {hasSlots && (
                        <ul className="draft-slot-groups" aria-label={`${c.courseCode} slots`}>
                          {slotGroups(c.slots).map((g) => (
                            <li key={g.key} className="draft-slot-group">
                              <Badge tone={g.type === 'Lecture' ? 'accent' : 'neutral'}>{g.key}</Badge>
                              <span className="text-footnote text-secondary">{g.meetings.map(meetingText).join(' · ')}</span>
                              {editable && (
                                <Button
                                  size="sm"
                                  variant="plain"
                                  icon="close"
                                  iconOnly
                                  label={`Remove ${g.key} of ${c.courseCode}`}
                                  onClick={() => setDroppingGroup({ course: c, group: g })}
                                />
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </span>
                    {editable && (
                      <span className="inline nowrap">
                        <Button size="sm" onClick={() => setPicking(c.courseCode)}>
                          {hasSlots ? 'Change slots' : 'Assign slots'}
                        </Button>
                        {c.mandatory ? (
                          user.role === 'advisor' && (
                            <Button size="sm" variant="plain" onClick={() => setQuery({ tab: 'mandatory' })}>
                              Request removal
                            </Button>
                          )
                        ) : (
                          <Button size="sm" variant="plain" icon="trash" iconOnly label={`Remove ${c.courseCode}`} onClick={() => setRemoving(c)} />
                        )}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <div className="stack">
          <Panel title="Credit hours">
            {!hours ? (
              <Skeleton width="60%" />
            ) : (
              <div className="stack-sm">
                <div className="figures">
                  <div className="figure">
                    <span className="figure-value">{hours.selected}</span>
                    <span className="figure-label">Selected</span>
                  </div>
                  <div className="figure">
                    <span className="figure-value">{hours.allowed ?? '—'}</span>
                    <span className="figure-label">{hours.allowed == null ? 'No allowance this semester' : 'Allowed'}</span>
                  </div>
                  {hours.extra > 0 && (
                    <div className="figure">
                      <span className="figure-value">+{hours.extra}</span>
                      <span className="figure-label">Extra</span>
                    </div>
                  )}
                  {hours.limit != null && (
                    <div className="figure">
                      <span className={`figure-value${hours.overLimit ? ' is-over' : ''}`}>{hours.remaining}</span>
                      <span className="figure-label">Remaining</span>
                    </div>
                  )}
                </div>
                {hours.limit != null && (
                  <div className="hours-bar" role="meter" aria-label="Credit hours used" aria-valuemin={0} aria-valuemax={hours.limit} aria-valuenow={hours.selected}>
                    <span className={`hours-bar-fill is-${bar.tone}`} style={{ width: `${bar.percent}%` }} />
                  </div>
                )}
              </div>
            )}
          </Panel>

          <Panel
            title="Ready check"
            description="Blocking issues stop the schedule from being marked ready."
            actions={readiness && <Badge tone={readiness.ready ? 'success' : 'danger'}>{readiness.ready ? 'Ready' : `${blocking.length} blocking`}</Badge>}
          >
            {!readiness ? (
              <Skeleton width="70%" />
            ) : blocking.length === 0 && warnings.length === 0 ? (
              <p className="inline text-callout">
                <Icon name="check" size={16} /> No issues. The schedule can be marked ready.
              </p>
            ) : (
              <ul className="rows issues">
                {[...blocking, ...warnings].map((issue, i) => {
                  const fixable = editable && issue.courseCode && courses.some((c) => c.courseCode === issue.courseCode)
                    && ['missingSlot', 'duplicateGroup', 'clash', 'lectureGroupMismatch'].includes(issue.type);
                  return (
                    <li key={i} className={`issue is-${issue.severity}`}>
                      <Icon name={issue.severity === 'blocking' ? 'alert' : 'info'} size={16} />
                      <span className="text-callout">{issue.message}</span>
                      {fixable && (
                        <Button size="sm" variant="plain" onClick={() => setPicking(issue.courseCode)}>
                          Assign slots
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>
      </div>

      {pickerOpen && (
        <AddCourseDialog
          student={student}
          termId={termId}
          termName={termName}
          courses={courses}
          hours={hours}
          onAdded={(result) =>
            // the dialog stays open: its rows and remaining hours follow the new list right away
            setDraft((d) => ({
              ...d,
              hours: result.hours,
              schedule: {
                ...d.schedule,
                courses: result.courses.map((c) => ({ ...c, slots: d.schedule.courses.find((o) => o.courseCode === c.courseCode)?.slots ?? [] })),
              },
            }))
          }
          onClose={() => {
            setPickerOpen(false);
            reloadDraft();
          }}
          // req 71 -> 76: straight from the picker to the course's slots
          onAssign={(code) => {
            setPickerOpen(false);
            reloadDraft();
            setPicking(code);
          }}
        />
      )}
      <Dialog
        open={Boolean(removing)}
        title={removing ? `Remove ${removing.courseCode} ${removing.courseName}?` : ''}
        description={
          removing?.slots?.length
            ? `Its ${removing.slots.length} assigned slot${removing.slots.length === 1 ? '' : 's'} (${slotSummary(removing.slots)}) will be released and the seats given back.`
            : 'It has no slots assigned yet.'
        }
        onClose={() => setRemoving(null)}
        submitLabel="Remove"
        destructive
        onSubmit={removeCourse}
        submitting={acting === 'remove'}
      />
      {/* Req 78 (Team 3): one group out, the course stays */}
      <Dialog
        open={Boolean(droppingGroup)}
        title={droppingGroup ? `Remove ${droppingGroup.group.key} from ${droppingGroup.course.courseCode}?` : ''}
        description={
          droppingGroup
            ? `The seat is given back. ${droppingGroup.course.courseCode} stays in the draft without its ${droppingGroup.group.type.toLowerCase()} until you assign one again.`
            : ''
        }
        onClose={() => setDroppingGroup(null)}
        submitLabel="Remove"
        destructive
        onSubmit={dropGroup}
        submitting={acting === 'drop'}
      />
      <Dialog
        open={confirming === 'ready'}
        title="Mark ready for student review?"
        description={`${student.fullName} will be able to see this schedule and request slot changes before the advising deadline. You can’t edit it unless it’s reopened.`}
        onClose={() => setConfirming('')}
        submitLabel="Mark ready"
        onSubmit={markReady}
        submitting={acting === 'ready'}
      />
      {picking && (
        <CourseSlotsDialog
          sid={sid}
          termId={termId}
          courseCode={picking}
          currentSlotIds={(schedule.slots ?? []).filter((s) => s.courseCode === picking).map((s) => String(s.slotId))}
          onClose={() => setPicking(null)}
          onSaved={(message) => {
            setPicking(null);
            toast.success(message);
            reloadDraft();
          }}
          onCleared={reloadDraft}
        />
      )}
      {reopenOpen && (
        <ReopenDialog
          scheduleId={schedule.scheduleId}
          onClose={() => setReopenOpen(false)}
          onDone={() => {
            setReopenOpen(false);
            toast.success('Schedule reopened');
            reloadDraft();
          }}
        />
      )}
    </div>
  );
}

// Req 71: the courses the student may take this term (Team 3, req 70) in Team 3's order, with a search.
// Each row adds the course with the offering for the student's major; rows that can't be added say
// why. Stays open after each add; Done closes it.
function AddCourseDialog({ student, termId, termName, courses, hours, onAdded, onClose, onAssign }) {
  const toast = useToast();
  const { data: eligible, error } = useLoad(() => api.get(`/eligible-courses/${student.studentId}`, { termId }), [student.studentId, termId]);
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState('');

  const context = {
    draftCodes: courses.map((c) => c.courseCode),
    major: student.major,
    semester: student.currentSemester,
    hours,
  };
  const rows = (eligible?.courses ?? []).filter((c) => matchesSearch(c, search));
  const usedUp = hours?.limit != null && hours.remaining <= 0;

  async function add(course, offeringId) {
    setAdding(course.courseCode);
    try {
      const result = await api.post(`/students/${student.id}/draft-schedule/courses`, { termId, offeringId });
      toast.success(`${course.courseCode} added`);
      onAdded(result);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setAdding('');
    }
  }

  return (
    <Dialog
      open
      wide
      title={`Add a course · ${termName}`}
      description={hours?.limit != null ? `${hours.remaining} of ${hours.limit} credit hours remaining.` : 'Courses the student may take this term.'}
      onClose={onClose}
      cancelLabel="Done"
    >
      {usedUp && <Notice tone="warning">The allowed hours are used up: no other course can be added without approved extra hours.</Notice>}
      {error && <Notice tone="danger">{error.message}</Notice>}
      <Field label="Search">
        <Input value={search} placeholder="Course code or name" onChange={(e) => setSearch(e.target.value)} />
      </Field>
      {!eligible && !error ? (
        <Skeleton width="80%" />
      ) : rows.length === 0 ? (
        <EmptyState icon="courses" title={eligible?.courses?.length ? 'No course matches the search' : 'No other course is eligible this term'} />
      ) : (
        <ul className="rows picker-rows">
          {rows.map((course) => {
            const row = pickerRow(course, context);
            const progression = PROGRESSION[course.progression];
            return (
              <li key={course.courseCode} className="inline-between" data-code={course.courseCode}>
                <span className="cell-two">
                  <span>
                    <strong className="tabular">{course.courseCode}</strong> {course.courseName}
                  </span>
                  <span className="inline">
                    {course.creditHours} credit hours
                    {progression && <Badge tone={progression.tone}>{progression.label}</Badge>}
                  </span>
                </span>
                <span className="inline nowrap">
                  {row.state === 'inDraft' && (
                    <>
                      <Badge tone="success">In draft</Badge>
                      {/* req 71 -> 76: a course just added has no slots yet */}
                      {!courses.find((c) => c.courseCode === course.courseCode)?.slots?.length && (
                        <Button size="sm" onClick={() => onAssign(course.courseCode)}>
                          Assign slots
                        </Button>
                      )}
                    </>
                  )}
                  {row.state === 'blocked' && (
                    <>
                      <span className="text-footnote text-secondary">{row.reason}</span>
                      <Button size="sm" disabled>
                        Add
                      </Button>
                    </>
                  )}
                  {row.state === 'add' && (
                    <Button
                      size="sm"
                      variant="primary"
                      icon="plus"
                      loading={adding === course.courseCode}
                      disabled={Boolean(adding)}
                      onClick={() => add(course, row.offeringId)}
                    >
                      Add
                    </Button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Dialog>
  );
}

// Reqs 75-77: a course's groups with live seats and clashes. Pick one group of each type; the
// student's current slots of the course start picked, so the same dialog adds or changes the course.
// onCleared(): the course's slots were given back here (the parent reloads, so currentSlotIds empties)
function CourseSlotsDialog({ sid, termId, courseCode, currentSlotIds, onClose, onSaved, onCleared }) {
  const { data, error, reload } = useLoad(() => api.get(`/eligible-courses/${sid}/slots`, { termId, courseCode }), [sid, termId, courseCode]);
  const [picked, setPicked] = useState(null); // { Lecture: groupKey, Tutorial: groupKey, Lab: groupKey }
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [saveError, setSaveError] = useState('');

  // Adding a missing part (e.g. the tutorial when only the lecture is assigned) isn't a change the server
  // allows yet, so: give the course's current seats back (req 78), keep the picks, then save them all as a
  // new assignment (req 76). Someone could take a freed seat in between; then pick another group.
  async function clearAndRepick() {
    setClearing(true);
    setSaveError('');
    try {
      await api.post(`/eligible-courses/${sid}/assignments/remove`, { termId, courseCode });
      onCleared();
      reload();
    } catch (e) {
      setSaveError(e.message);
    } finally {
      setClearing(false);
    }
  }

  // Every group of the course, keyed "offering|type|number", with its meetings
  const groups = useMemo(() => {
    const all = [];
    for (const o of data?.offerings ?? []) {
      for (const lecture of o.lectureGroups) {
        all.push({ ...lecture, key: `${o.offeringId}|Lecture|${lecture.groupNumber}` });
        for (const s of lecture.sections) all.push({ ...s, key: `${o.offeringId}|${s.type}|${s.groupNumber}`, under: lecture.groupNumber });
      }
      for (const s of o.sections) all.push({ ...s, key: `${o.offeringId}|${s.type}|${s.groupNumber}` });
    }
    return all;
  }, [data]);

  // Start from what the student has now
  const current = useMemo(() => {
    const start = {};
    for (const g of groups) if (g.meetings.some((m) => currentSlotIds.includes(String(m.slotId)))) start[g.type] = g.key;
    return start;
  }, [groups, currentSlotIds]);
  const choice = picked ?? current;
  const types = ['Lecture', 'Tutorial', 'Lab'].filter((t) => groups.some((g) => g.type === t));
  const lectureNumber = groups.find((g) => g.key === choice.Lecture)?.groupNumber;

  const chosenIds = Object.values(choice).flatMap((key) => groups.find((g) => g.key === key)?.meetings.map((m) => String(m.slotId)) ?? []);
  const toIds = chosenIds.filter((id) => !currentSlotIds.includes(id));
  const fromIds = currentSlotIds.filter((id) => !chosenIds.includes(id));
  const nothingChanged = !toIds.length && !fromIds.length;
  // A change gives up some slots and takes others; only taking (a new part) isn't a change the server allows
  const addOnly = currentSlotIds.length > 0 && toIds.length > 0 && fromIds.length === 0;

  async function save() {
    setSaving(true);
    setSaveError('');
    try {
      let result;
      if (!currentSlotIds.length) {
        result = await api.post(`/eligible-courses/${sid}/assignments`, { termId, courseCode, slotIds: toIds });
      } else if (!toIds.length) {
        // Only giving slots up (e.g. dropping the lab): a partial removal (req 78)
        result = await api.post(`/eligible-courses/${sid}/assignments/remove`, { termId, courseCode, slotIds: fromIds });
      } else {
        result = await api.patch(`/eligible-courses/${sid}/assignments`, { termId, courseCode, fromSlotIds: fromIds, toSlotIds: toIds });
      }
      onSaved(result.message);
    } catch (e) {
      setSaveError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      wide
      title={data ? `${data.course.code} · ${data.course.name}` : courseCode}
      description="Pick one group of each kind. Seats are taken only when you save."
      onClose={onClose}
      submitLabel={currentSlotIds.length ? 'Save changes' : 'Assign slots'}
      onSubmit={save}
      submitting={saving}
      submitDisabled={nothingChanged || addOnly}
    >
      {addOnly && (
        <Notice
          tone="info"
          title="Adding a missing part"
          action={
            <Button size="sm" onClick={clearAndRepick} loading={clearing}>
              Give back its slots and pick again
            </Button>
          }
        >
          The course’s current seats are given back first; your picks stay, then save them all together.
        </Notice>
      )}
      {(error || saveError) && <Notice tone="danger">{saveError || error.message}</Notice>}
      {data?.message && <Notice tone="warning">{data.message}</Notice>}
      {!data && !error && <Skeleton width="80%" />}
      {types.map((type) => {
        const options = groups.filter((g) => g.type === type);
        return (
          <fieldset key={type} className="fieldset-plain stack-sm">
            <legend className="field-label">
              {type}
              {type !== 'Lecture' && lectureNumber ? <span className="text-secondary"> · groups under lecture {lectureNumber} first</span> : null}
            </legend>
            <div className="slot-options">
              {[...options]
                .sort((a, b) => (type !== 'Lecture' && lectureNumber ? (b.under === lectureNumber) - (a.under === lectureNumber) : 0) || a.groupNumber - b.groupNumber)
                .map((g) => {
                  const on = choice[type] === g.key;
                  const full = g.meetings.some((m) => m.full && !m.inSchedule);
                  const clashes = g.meetings.flatMap((m) => m.clashes ?? []).filter((c) => !currentSlotIds.length || !c.includes(courseCode));
                  const seats = Math.min(...g.meetings.map((m) => m.remainingCapacity));
                  return (
                    <label key={g.key} className={`slot-option${on ? ' is-on' : ''}${full ? ' is-full' : ''}`}>
                      <input
                        type="radio"
                        name={type}
                        checked={on}
                        disabled={full && !on}
                        onChange={() => setPicked({ ...choice, [type]: g.key })}
                        // Clicking the picked group again drops that part (e.g. no lab)
                        onClick={() => {
                          if (!on) return;
                          const { [type]: _dropped, ...rest } = choice;
                          setPicked(rest);
                        }}
                      />
                      <span className="slot-option-head">
                        <strong>
                          {type} {g.groupNumber}
                        </strong>
                        <Badge tone={full ? 'danger' : seats <= 3 ? 'warning' : 'success'}>{full ? 'Full' : `${seats} seats left`}</Badge>
                      </span>
                      <span className="text-footnote text-secondary">{g.meetings.map(meetingText).join(' · ')}</span>
                      {g.under && type !== 'Lecture' && <span className="text-caption text-secondary">Lecture {g.under}{g.major ? ` · ${g.major}` : ''}</span>}
                      {clashes.length > 0 && <span className="text-caption slot-option-clash">{clashes[0]}</span>}
                    </label>
                  );
                })}
            </div>
          </fieldset>
        );
      })}
    </Dialog>
  );
}

// Req 82: reopen a processed schedule; the reason is required and kept in the history
const REASON_MAX = 500; // same limit as the server (reopenScheduleSchema)

function ReopenDialog({ scheduleId, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function reopen() {
    setSaving(true);
    setError('');
    try {
      await api.patch(`/schedules/${scheduleId}/reopen`, { reason: reason.trim() });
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
      title="Reopen the schedule"
      description="It goes back to Draft and is hidden from the student until it’s marked Ready for Student Review again."
      onClose={onClose}
      submitLabel="Reopen"
      onSubmit={reopen}
      submitting={saving}
      submitDisabled={!reason.trim()}
    >
      {error && <Notice tone="danger">{error}</Notice>}
      <Field label="Reason" hint={`Kept in the schedule history. ${reason.length}/${REASON_MAX}`}>
        <TextArea value={reason} maxLength={REASON_MAX} onChange={(e) => setReason(e.target.value)} rows={3} />
      </Field>
    </Dialog>
  );
}
