// The draft-schedule workspace for one advising student and term (Teams 3 and 4, Sprint 2):
//   req 62  open the draft (the student's preferences are shown beside it)
//   req 61/70  mandatory and other eligible courses to pick from
//   req 75-78  a course's lecture, tutorial and lab groups with live seats and clashes; assign, change, remove
//   req 79  every validation issue, with the credit-hour figures
//   req 81-82  process a schedule that's ready, reopen a processed one with a reason
// Used by the advisor's advising details and the coordinator's student details.
import { useMemo, useState } from 'react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import {
  Badge, Button, Dialog, EmptyState, Field, FilterSelect, Icon, Notice, Panel, Skeleton, StatusBadge, TextArea, Toolbar, useToast,
} from '../../components/ui';
import { PreferencesView } from '../academic/PreferencesView.jsx';
import './advising.css';

const EDITABLE = ['Draft', 'Reopened'];
const meetingText = (m) => `${m.day} ${m.startTime}–${m.endTime}${m.room ? ` · ${m.room}` : ''}`;

export function DraftSchedule({ student, terms, termId, onTermChange }) {
  const toast = useToast();
  const sid = student.studentId; // university ID, for Team 3's eligible-courses routes
  const { data: schedule, error: scheduleError, reload: reloadSchedule } = useLoad(
    () =>
      termId
        ? api.get(`/students/${student.id}/schedule`, { termId }).then((d) => d.schedule).catch((e) => {
            if (e.status === 404) return null;
            throw e;
          })
        : null,
    [student.id, termId]
  );
  const { data: eligible, reload: reloadEligible } = useLoad(
    () => (termId ? api.get(`/eligible-courses/${sid}`, { termId }) : null),
    [sid, termId]
  );
  const { data: mandatory } = useLoad(
    () => api.get(`/advising/students/${sid}/mandatory-candidates`).then((d) => d.mandatoryCandidates).catch(() => []),
    [sid]
  );
  const { data: validation, reload: reloadValidation } = useLoad(
    () => (termId && schedule ? api.get(`/eligible-courses/${sid}/validation`, { termId }) : null),
    [sid, termId, schedule]
  );
  const { data: prefs } = useLoad(
    () => (termId ? api.get(`/schedule-preferences/students/${sid}/terms/${termId}`).catch(() => null) : null),
    [sid, termId]
  );

  const [opening, setOpening] = useState(false);
  const [picking, setPicking] = useState(null); // course code whose slots are open
  const [removing, setRemoving] = useState('');
  const [acting, setActing] = useState('');
  const [reopenOpen, setReopenOpen] = useState(false);
  const [error, setError] = useState('');

  const editable = schedule && EDITABLE.includes(schedule.status);
  const inSchedule = useMemo(() => new Set((schedule?.slots ?? []).map((s) => s.courseCode)), [schedule]);
  const refreshAll = () => {
    reloadSchedule();
    reloadEligible();
  };
  // Validation follows the schedule (it reloads when the schedule object changes)
  void reloadValidation;

  async function openDraft() {
    setOpening(true);
    setError('');
    try {
      await api.post(`/students/${student.id}/draft-schedule`, { termId });
      toast.success('Draft schedule opened');
      refreshAll();
    } catch (e) {
      setError(e.message);
    } finally {
      setOpening(false);
    }
  }

  async function removeCourse(code) {
    setRemoving(code);
    setError('');
    try {
      const result = await api.post(`/eligible-courses/${sid}/assignments/remove`, { termId, courseCode: code });
      toast.success(result.message);
      refreshAll();
    } catch (e) {
      setError(e.message);
    } finally {
      setRemoving('');
    }
  }

  async function process() {
    setActing('process');
    setError('');
    try {
      await api.patch(`/schedules/${schedule.scheduleId}/process`);
      toast.success('Schedule processed');
      refreshAll();
    } catch (e) {
      setError(e.message);
    } finally {
      setActing('');
    }
  }

  const termPicker = (
    <Toolbar>
      <FilterSelect
        label="Term"
        anyLabel={terms ? 'Choose a term' : 'Loading…'}
        value={termId ?? ''}
        onChange={onTermChange}
        options={(terms ?? []).map((t) => ({ value: t._id, label: t.name }))}
      />
      {schedule && (
        <span className="inline toolbar-end">
          <StatusBadge status={schedule.status} />
          {schedule.status === 'Ready for Student Review' && (
            <Button variant="success" onClick={process} loading={acting === 'process'}>
              Process schedule
            </Button>
          )}
          {schedule.status === 'Processed' && <Button onClick={() => setReopenOpen(true)}>Reopen with a reason</Button>}
        </span>
      )}
    </Toolbar>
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

  if (schedule === null) {
    return (
      <div className="stack">
        {error && <Notice tone="danger">{error}</Notice>}
        <Panel padded={false}>
          {termPicker}
          <EmptyState
            icon="templates"
            title="No schedule for this term yet"
            action={
              <Button variant="primary" icon="plus" onClick={openDraft} loading={opening}>
                Open a draft schedule
              </Button>
            }
          >
            Start an empty draft, then add the student’s courses one at a time.
          </EmptyState>
        </Panel>
        {prefs && (
          <Panel title="Student’s preferences" description="Considered while building; never required.">
            <PreferencesView preferences={prefs.preferences} message={prefs.message} compact />
          </Panel>
        )}
      </div>
    );
  }

  const mandatoryCodes = new Set((mandatory ?? []).map((m) => m.courseCode));
  const courseRows = [
    ...(mandatory ?? []).map((m) => ({ code: m.courseCode, name: m.courseName, creditHours: m.creditHours, mandatory: m.reason })),
    ...(eligible?.courses ?? [])
      .filter((c) => !mandatoryCodes.has(c.courseCode))
      .map((c) => ({ code: c.courseCode, name: c.courseName, creditHours: c.creditHours, progression: c.progression })),
  ];
  const issues = validation?.issues ?? [];

  return (
    <div className="stack">
      {(error || scheduleError) && <Notice tone="danger">{error || scheduleError.message}</Notice>}
      {schedule && !editable && (
        <Notice tone="info" title={`This schedule is ${schedule.status}`}>
          {schedule.status === 'Processed'
            ? 'Reopen it to change courses again.'
            : 'Courses can only be changed while it’s a Draft or Reopened. Slot-change requests are answered from Slot-change requests.'}
        </Notice>
      )}

      <Panel padded={false}>
        {termPicker}
        <div className="panel-body">
          {schedule ? <WeeklySchedule slots={schedule.slots} emptyText="No courses yet. Add some from the list below." /> : <Skeleton width="100%" height="16rem" />}
        </div>
      </Panel>

      <div className="split">
        <Panel
          padded={false}
          title="Courses"
          description="Mandatory courses first (failed or unattended), then the others the student may take."
        >
          {!eligible ? (
            <div className="panel-body">
              <Skeleton width="60%" />
            </div>
          ) : courseRows.length === 0 ? (
            <EmptyState icon="courses" title="No course to add">
              Nothing the student may take is offered this term.
            </EmptyState>
          ) : (
            <ul className="draft-courses">
              {courseRows.map((c) => {
                const added = inSchedule.has(c.code);
                return (
                  <li key={c.code} className={`draft-course${added ? ' is-added' : ''}`}>
                    <span className="draft-course-mark" aria-hidden="true">
                      {added && <Icon name="check" size={14} strokeWidth={2.5} />}
                    </span>
                    <span className="cell-two">
                      <span>
                        <strong className="tabular">{c.code}</strong> {c.name}
                      </span>
                      <span className="inline">
                        {c.creditHours} credit hours
                        {c.mandatory && <Badge tone="danger">Mandatory · {c.mandatory}</Badge>}
                        {c.progression === 'future' && <Badge>Later semester</Badge>}
                      </span>
                    </span>
                    {editable && (
                      <span className="inline nowrap">
                        <Button size="sm" onClick={() => setPicking(c.code)}>
                          {added ? 'Change slots' : 'Add'}
                        </Button>
                        {added && (
                          <Button size="sm" variant="plain" icon="trash" iconOnly label={`Remove ${c.code}`} loading={removing === c.code} onClick={() => removeCourse(c.code)} />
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
            {!validation ? (
              <Skeleton width="60%" />
            ) : (
              <div className="figures">
                <div className="figure">
                  <span className="figure-value">{validation.creditHours.selected}</span>
                  <span className="figure-label">Selected</span>
                </div>
                <div className="figure">
                  <span className="figure-value">{validation.creditHours.allowed ?? '—'}</span>
                  <span className="figure-label">
                    Allowed
                    {validation.creditHours.approvedExtra ? ` (incl. ${validation.creditHours.approvedExtra} extra)` : ''}
                  </span>
                </div>
                <div className="figure">
                  <span className="figure-value">{validation.creditHours.remaining ?? '—'}</span>
                  <span className="figure-label">Remaining</span>
                </div>
              </div>
            )}
          </Panel>

          <Panel
            title="Validation"
            description="Blocking issues stop the schedule from being marked ready."
            actions={validation && <Badge tone={validation.summary.valid ? 'success' : 'danger'}>{validation.summary.valid ? 'Valid' : `${validation.summary.blocking} blocking`}</Badge>}
          >
            {!validation ? (
              <Skeleton width="70%" />
            ) : issues.length === 0 ? (
              <p className="inline text-callout">
                <Icon name="check" size={16} /> No issues. The schedule is complete.
              </p>
            ) : (
              <ul className="rows issues">
                {issues.map((issue, i) => (
                  <li key={i} className={`issue is-${issue.severity}`}>
                    <Icon name={issue.severity === 'blocking' ? 'alert' : 'info'} size={16} />
                    <span className="text-callout">{issue.message}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {prefs && (
            <Panel title="Preferences">
              <PreferencesView preferences={prefs.preferences} message={prefs.message} compact />
            </Panel>
          )}
        </div>
      </div>

      {picking && (
        <CourseSlotsDialog
          sid={sid}
          termId={termId}
          courseCode={picking}
          currentSlotIds={(schedule?.slots ?? []).filter((s) => s.courseCode === picking).map((s) => String(s.slotId))}
          onClose={() => setPicking(null)}
          onSaved={(message) => {
            setPicking(null);
            toast.success(message);
            refreshAll();
          }}
        />
      )}
      {reopenOpen && (
        <ReopenDialog
          scheduleId={schedule.scheduleId}
          onClose={() => setReopenOpen(false)}
          onDone={() => {
            setReopenOpen(false);
            toast.success('Schedule reopened');
            refreshAll();
          }}
        />
      )}
    </div>
  );
}

// Reqs 75-77: a course's groups with live seats and clashes. Pick one group of each type; the
// student's current slots of the course start picked, so the same dialog adds or changes the course.
function CourseSlotsDialog({ sid, termId, courseCode, currentSlotIds, onClose, onSaved }) {
  const { data, error } = useLoad(() => api.get(`/eligible-courses/${sid}/slots`, { termId, courseCode }), [sid, termId, courseCode]);
  const [picked, setPicked] = useState(null); // { Lecture: groupKey, Tutorial: groupKey, Lab: groupKey }
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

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
      submitLabel={currentSlotIds.length ? 'Save changes' : 'Add to schedule'}
      onSubmit={save}
      submitting={saving}
      submitDisabled={nothingChanged || addOnly}
    >
      {addOnly && (
        <Notice tone="info">
          To add a part this course is missing, remove the course and add it again with every part picked.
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
