// The draft-schedule workspace for one advising student and term (Teams 3, 4 and 5, Sprint 2):
//   req 62  open the draft (the student's preferences are shown beside it)
//   req 70/71/72  the draft's course list: add an eligible course, remove a non-mandatory one
//                 (mandatory courses join the list through Team 5's req 63)
//   req 73  selected, allowed, extra (paid or deferred) and remaining credit hours
//   req 74  save the draft; "last saved"
//   req 75-78  a listed course's lecture, tutorial and lab groups with live seats and clashes;
//              assign (also a course's missing parts), change, remove
//   req 79/80  every issue (Team 3's validation plus Team 4's checks), then Mark ready
//   req 81-82  process a schedule that's ready, reopen a processed one with a reason
// Used by the advisor's advising details and the coordinator's student details.
import { useMemo, useState } from 'react';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import {
  Badge, Button, Dialog, EmptyState, Field, FilterSelect, Icon, Notice, Panel, Skeleton, StatusBadge, TextArea, Toolbar, useToast,
} from '../../components/ui';
import { PreferencesView } from '../academic/PreferencesView.jsx';
import './advising.css';

const EDITABLE = ['Draft', 'Reopened'];
const meetingText = (m) => `${m.day} ${m.startTime}–${m.endTime}${m.room ? ` · ${m.room}` : ''}`;
// The draft API answers 404 for "no draft in this term yet": that's a state, not an error
const orNull = (promise) =>
  promise.catch((e) => {
    if (e.status === 404) return null;
    throw e;
  });

export function DraftSchedule({ student, terms, termId, onTermChange }) {
  const toast = useToast();
  const sid = student.studentId; // university ID, for Team 3's eligible-courses routes
  const base = `/students/${student.id}/draft-schedule`;
  const { data: draft, error: draftError, reload: reloadDraft } = useLoad(
    () => (termId ? orNull(api.get(base, { termId })) : null),
    [student.id, termId]
  );
  const schedule = draft?.schedule;
  const editable = schedule && EDITABLE.includes(schedule.status);
  const { data: eligible, reload: reloadEligible } = useLoad(
    () => (termId && editable ? api.get(`/eligible-courses/${sid}`, { termId }).catch(() => null) : null),
    [sid, termId, editable]
  );
  const { data: mandatory } = useLoad(
    () => api.get(`/advising/students/${sid}/mandatory-candidates`).then((d) => d.mandatoryCandidates).catch(() => []),
    [sid]
  );
  // Readiness follows the draft (it reloads whenever the draft object changes)
  const { data: readiness } = useLoad(() => (termId && schedule ? api.get(`${base}/readiness`, { termId }).catch(() => null) : null), [draft]);
  const { data: openPrefs } = useLoad(
    () => (termId && draft === null ? api.get(`/schedule-preferences/students/${sid}/terms/${termId}`).catch(() => null) : null),
    [sid, termId, draft]
  );

  const [busy, setBusy] = useState('');
  const [picking, setPicking] = useState(null); // course code whose slots are open
  const [reopenOpen, setReopenOpen] = useState(false);
  const [error, setError] = useState('');

  const listed = schedule?.courses ?? [];
  const listedCodes = useMemo(() => new Set(listed.map((c) => c.courseCode)), [listed]);
  const refresh = () => {
    reloadDraft();
    reloadEligible();
  };

  // Every action goes through here: one at a time, errors shown above the workspace
  async function run(key, work, success) {
    setBusy(key);
    setError('');
    try {
      const result = await work();
      if (success) toast.success(typeof success === 'function' ? success(result) : success);
      refresh();
      return result;
    } catch (e) {
      setError(e.message);
      return null;
    } finally {
      setBusy('');
    }
  }

  const openDraft = () => run('open', () => api.post(base, { termId }), 'Draft schedule opened');
  const save = () => run('save', () => api.post(`${base}/save`, { termId }), 'Draft saved');
  const markReady = () => run('ready', () => api.post(`${base}/ready`, { termId }), 'Ready for the student to review');
  const process = () => run('process', () => api.patch(`/schedules/${schedule.scheduleId}/process`), 'Schedule processed');
  const addCourse = async (course) => {
    const added = await run(`add-${course.courseCode}`, () => api.post(`${base}/courses`, { termId, offeringId: course.offerings[0].offeringId }), `${course.courseCode} added`);
    if (added) setPicking(course.courseCode); // straight on to picking its slots
  };
  const removeCourse = (course) =>
    run(`remove-${course.courseCode}`, () => api.del(`${base}/courses/${course.courseId}`, { termId }), `${course.courseCode} removed`);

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
          {/* Req 74: when the draft last changed, and by whom */}
          {schedule.lastSavedAt && (
            <span className="text-footnote text-secondary">
              Saved {formatDateTime(schedule.lastSavedAt)}
              {schedule.lastSavedBy ? ` by ${schedule.lastSavedBy.fullName}` : ''}
            </span>
          )}
          <StatusBadge status={schedule.status} />
          {editable && (
            <>
              <Button onClick={save} loading={busy === 'save'} disabled={Boolean(busy)}>
                Save draft
              </Button>
              <Button variant="primary" onClick={markReady} loading={busy === 'ready'} disabled={Boolean(busy) || readiness?.ready === false}>
                Mark ready for review
              </Button>
            </>
          )}
          {schedule.status === 'Ready for Student Review' && (
            <Button variant="primary" onClick={process} loading={busy === 'process'} disabled={Boolean(busy)}>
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

  if (draft === null) {
    return (
      <div className="stack">
        {error && <Notice tone="danger">{error}</Notice>}
        <Panel padded={false}>
          {termPicker}
          <EmptyState
            icon="templates"
            title="No draft for this term yet"
            action={
              <Button variant="primary" icon="plus" onClick={openDraft} loading={busy === 'open'}>
                Open a draft schedule
              </Button>
            }
          >
            Start an empty draft, then add the student’s courses one at a time.
          </EmptyState>
        </Panel>
        {openPrefs && (
          <Panel title="Student’s preferences" description="Considered while building; never required.">
            <PreferencesView preferences={openPrefs.preferences} message={openPrefs.message} />
          </Panel>
        )}
      </div>
    );
  }

  // Courses the advisor can add: eligible (req 70), not listed yet, with a published offering.
  // Mandatory courses that aren't listed yet wait for Team 5's req 63.
  const mandatoryWaiting = (mandatory ?? []).filter((m) => !listedCodes.has(m.courseCode));
  const addable = (eligible?.courses ?? []).filter((c) => !listedCodes.has(c.courseCode) && c.offerings?.length);
  const hours = draft?.hours;
  const blocking = readiness?.blocking ?? [];
  const warnings = readiness?.warnings ?? [];

  return (
    <div className="stack">
      {(error || draftError) && <Notice tone="danger">{error || draftError.message}</Notice>}
      {schedule && !editable && (
        <Notice tone="info" title={`This schedule is ${schedule.status}`}>
          {schedule.status === 'Processed'
            ? 'Reopen it to change courses again.'
            : 'Courses can only change while it’s a Draft or Reopened. Slot changes are answered under Slot changes.'}
        </Notice>
      )}

      <Panel padded={false}>
        {termPicker}
        <div className="panel-body">
          {schedule ? <WeeklySchedule slots={schedule.slots} emptyText="No slots yet. Add a course, then pick its groups." /> : <Skeleton width="100%" height="16rem" />}
        </div>
      </Panel>

      <div className="split">
        <div className="stack">
          {/* Req 71-72, 75-78: the draft's course list */}
          <Panel padded={false} title="Courses in the draft" description="Each course needs its lecture, tutorial and lab picked.">
            {!schedule ? (
              <div className="panel-body">
                <Skeleton width="60%" />
              </div>
            ) : listed.length === 0 ? (
              <EmptyState icon="courses" title="No courses yet">
                Add courses from the list below.
              </EmptyState>
            ) : (
              <ul className="draft-courses">
                {listed.map((c) => {
                  const hasSlots = c.slots?.length > 0;
                  return (
                    <li key={c.courseId} className={`draft-course${hasSlots ? ' is-added' : ''}`}>
                      <span className="draft-course-mark" aria-hidden="true">
                        {hasSlots && <Icon name="check" size={14} strokeWidth={2.5} />}
                      </span>
                      <span className="cell-two">
                        <span>
                          <strong className="tabular">{c.courseCode}</strong> {c.courseName}
                        </span>
                        <span>
                          {[
                            `${c.creditHours} credit hours`,
                            c.mandatory && 'Mandatory',
                            c.courseType === 'elective' && 'Elective',
                            hasSlots ? [...new Set(c.slots.map((s) => `${s.type} ${s.groupNumber}`))].join(', ') : 'No slots yet',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                      {editable && (
                        <span className="inline nowrap">
                          <Button size="sm" variant={hasSlots ? 'secondary' : 'primary'} onClick={() => setPicking(c.courseCode)}>
                            {hasSlots ? 'Change slots' : 'Pick slots'}
                          </Button>
                          {!c.mandatory && (
                            <Button
                              size="sm"
                              variant="plain"
                              icon="trash"
                              iconOnly
                              label={`Remove ${c.courseCode}`}
                              loading={busy === `remove-${c.courseCode}`}
                              onClick={() => removeCourse(c)}
                            />
                          )}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          {editable && (
            <Panel padded={false} title="Add a course" description="Courses the student may take this term.">
              {!eligible ? (
                <div className="panel-body">
                  <Skeleton width="50%" />
                </div>
              ) : addable.length === 0 && mandatoryWaiting.length === 0 ? (
                <p className="panel-body text-callout text-secondary">Nothing else the student may take is offered this term.</p>
              ) : (
                <ul className="draft-courses">
                  {mandatoryWaiting.map((m) => (
                    <li key={`m-${m.courseCode}`} className="draft-course">
                      <span className="draft-course-mark" aria-hidden="true" />
                      <span className="cell-two">
                        <span>
                          <strong className="tabular">{m.courseCode}</strong> {m.courseName}
                        </span>
                        <span>Mandatory ({m.reason}) · added with the mandatory courses</span>
                      </span>
                      <span />
                    </li>
                  ))}
                  {addable.map((c) => (
                    <li key={c.courseCode} className="draft-course">
                      <span className="draft-course-mark" aria-hidden="true" />
                      <span className="cell-two">
                        <span>
                          <strong className="tabular">{c.courseCode}</strong> {c.courseName}
                        </span>
                        <span>
                          {c.creditHours} credit hours{c.progression === 'future' ? ' · from a later semester' : ''}
                        </span>
                      </span>
                      <Button size="sm" icon="plus" onClick={() => addCourse(c)} loading={busy === `add-${c.courseCode}`} disabled={Boolean(busy)}>
                        Add
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}
        </div>

        <div className="stack">
          {/* Req 73 */}
          <Panel title="Credit hours" actions={hours?.overLimit && <Badge tone="danger">Over the limit</Badge>}>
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
                    <span className="figure-value">{hours.limit ?? '—'}</span>
                    <span className="figure-label">Allowed{hours.extra ? ` (${hours.allowed} + ${hours.extra} extra)` : ''}</span>
                  </div>
                  <div className="figure">
                    <span className="figure-value">{hours.remaining ?? '—'}</span>
                    <span className="figure-label">Remaining</span>
                  </div>
                </div>
                {hours.warning && <p className="text-footnote text-secondary">{hours.warning}</p>}
                <p className="text-footnote text-secondary">Extra hours count once they’re paid or deferred.</p>
              </div>
            )}
          </Panel>

          {/* Reqs 79-80 */}
          <Panel
            title="Ready for review?"
            description="Blocking issues stop Mark ready."
            actions={readiness && <Badge tone={readiness.ready ? 'success' : 'danger'}>{readiness.ready ? 'Ready' : `${blocking.length} blocking`}</Badge>}
          >
            {!readiness ? (
              <Skeleton width="70%" />
            ) : blocking.length + warnings.length === 0 ? (
              <p className="inline text-callout">
                <Icon name="check" size={16} /> No issues. The schedule is complete.
              </p>
            ) : (
              <ul className="rows issues">
                {[...blocking, ...warnings].map((issue, i) => (
                  <li key={i} className={`issue is-${issue.severity === 'blocking' ? 'blocking' : 'warning'}`}>
                    <Icon name={issue.severity === 'blocking' ? 'alert' : 'info'} size={16} />
                    <span className="text-callout">{issue.message}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {draft?.preferences && (
            <Panel title="Preferences">
              <PreferencesView preferences={draft.preferences.preferences} message={draft.preferences.message} />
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
            refresh();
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
            refresh();
          }}
        />
      )}
    </div>
  );
}

// Reqs 75-78: a listed course's groups with live seats and clashes. Pick one group of each kind;
// the student's current slots start picked, so the same dialog assigns, completes, changes or drops.
function CourseSlotsDialog({ sid, termId, courseCode, currentSlotIds, onClose, onSaved }) {
  const { data, error } = useLoad(() => api.get(`/eligible-courses/${sid}/slots`, { termId, courseCode }), [sid, termId, courseCode]);
  const [picked, setPicked] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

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

  async function save() {
    setSaving(true);
    setSaveError('');
    try {
      let result;
      if (!fromIds.length) {
        // New slots only: a first assignment, or the course's missing parts (req 76)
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
      submitDisabled={!toIds.length && !fromIds.length}
    >
      {(error || saveError) && <Notice tone="danger">{saveError || error.message}</Notice>}
      {data?.message && <Notice tone="warning">{data.message}</Notice>}
      {!data && !error && <Skeleton width="80%" />}
      {types.map((type) => {
        const options = groups.filter((g) => g.type === type);
        return (
          <fieldset key={type} className="fieldset-plain stack-sm">
            <legend className="field-label">
              {type}
              {type !== 'Lecture' && lectureNumber ? <span className="text-secondary"> · lecture {lectureNumber}’s groups first</span> : null}
            </legend>
            <div className="slot-options">
              {[...options]
                .sort((a, b) => (type !== 'Lecture' && lectureNumber ? (b.under === lectureNumber) - (a.under === lectureNumber) : 0) || a.groupNumber - b.groupNumber)
                .map((g) => {
                  const on = choice[type] === g.key;
                  const full = g.meetings.some((m) => m.full && !m.inSchedule);
                  const clashes = g.meetings.flatMap((m) => m.clashes ?? []).filter((c) => !c.includes(courseCode));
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
                        {full ? (
                          <Badge tone="danger">Full</Badge>
                        ) : (
                          <span className={`text-footnote tabular${seats <= 3 ? ' slot-option-low' : ' text-secondary'}`}>
                            {seats} {seats === 1 ? 'seat' : 'seats'} left
                          </span>
                        )}
                      </span>
                      <span className="text-footnote text-secondary">{g.meetings.map(meetingText).join(' · ')}</span>
                      {g.under && type !== 'Lecture' && (
                        <span className="text-caption text-secondary">
                          Lecture {g.under}
                          {g.major ? ` · ${g.major}` : ''}
                        </span>
                      )}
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
      description="It goes back to Reopened and is hidden from the student until it’s ready again."
      onClose={onClose}
      submitLabel="Reopen"
      onSubmit={reopen}
      submitting={saving}
      submitDisabled={!reason.trim()}
    >
      {error && <Notice tone="danger">{error}</Notice>}
      <Field label="Reason" hint="The student and the history see it.">
        <TextArea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} />
      </Field>
    </Dialog>
  );
}
