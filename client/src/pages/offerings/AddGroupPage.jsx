// Req 22: a new tutorial group for a semester. Every core course of a major has the same groups in a
// semester (a tutorial group is the same students in every course), so a group is added to all of them
// at once: pick the lecture group it joins, place its tutorial and lab in each course (one course at a
// time, in that course's week), review, then save all together (POST /add-group: all or nothing).
// Electives and humanities may take it too (optional). Also: remove a group from every course at once.
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { useTerms } from '../../components/schedule/TermSelect.jsx';
import {
  Button, ConfirmDialog, Dialog, ErrorNotice, Field, Input, Notice, Panel, Select, Skeleton, useToast,
} from '../../components/ui';
import { FormStepper } from '../../components/ui/FormStepper.jsx';
import { DAYS, MAJORS, PERIODS, SEMESTERS, dayLabel, rangesText } from './offeringFields.js';
import './offerings.css';

const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th'];
const timeText = (day, startTime) => `${dayLabel(day)} ${startTime}–${PERIODS.find((p) => p.startTime === startTime)?.endTime ?? ''}`;
// A button that may be disabled, with why on hover (browsers show no tooltip on a disabled button itself)
const WithReason = ({ reason, children }) => (reason ? <span className="why-disabled" title={reason}>{children}</span> : children);

const sameRoom = (a, b) => Boolean(a?.trim() && b?.trim()) && a.trim().toUpperCase() === b.trim().toUpperCase();

export function AddGroupPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [query, setQuery] = useQueryState();
  const { termId } = query;
  const { data: terms } = useTerms();
  const [major, setMajor] = useState(query.major || 'CSEN');
  const [semester, setSemester] = useState(query.semester || '');
  const [step, setStep] = useState(0);
  const [withGroup, setWithGroup] = useState(null); // a group of the lecture group the new one joins
  const [groupNumber, setGroupNumber] = useState('');
  const [optional, setOptional] = useState([]); // electives / humanities that take it too
  const [placed, setPlaced] = useState({}); // { offeringId: [{ key, type, day, startTime, room, instructorId, maxCapacity }] }
  const [placing, setPlacing] = useState(null); // { offeringId, day, startTime }
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);
  const [removing, setRemoving] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);

  // The semester's courses with tutorial groups, and what a new group needs in each
  const { data: semesterData, error: loadError } = useLoad(
    () => (termId && semester ? api.get('/course-offerings/semester-groups', { termId, major, semester }) : null),
    [termId, major, semester]
  );
  const { data: termSlots } = useLoad(
    () => (termId ? api.get('/course-offerings/term-slots', { termId }).then((d) => d.slots) : null),
    [termId]
  );
  useEffect(() => {
    if (semesterData) {
      setGroupNumber(String(semesterData.nextGroupNumber));
      // ?join=new (from the slot box of a core course): start with "A new lecture group"
      setWithGroup(query.join === 'new' && semesterData.partition.length ? 'new' : semesterData.partition[0]?.[0] ?? null);
      setOptional([]);
      setPlaced({});
      setStep(0);
    }
  }, [semesterData]);

  const courses = useMemo(
    () => (semesterData?.offerings ?? []).filter((o) => o.required || optional.includes(String(o.offeringId))),
    [semesterData, optional]
  );
  // Each course's details (its lectures, instructors) for its week
  const ids = courses.map((o) => String(o.offeringId)).join(',');
  const { data: details } = useLoad(
    () => (ids ? Promise.all(courses.map((o) => api.get(`/course-offerings/${o.offeringId}`).then((d) => d.offering))) : null),
    [ids]
  );
  const detailOf = (id) => (details ?? []).find((d) => String(d._id) === String(id));

  // withGroup 'new': the group starts a new lecture group, so each course also gets that lecture
  const newLecture = withGroup === 'new';
  const lectureNumber = newLecture ? semesterData?.nextLectureGroup : null;
  // "Lecture 3" for a new lecture's meeting, "Tutorial 5" / "Lab 5" for the group's
  const labelOf = (m) => (m.type === 'Lecture' ? `Lecture ${lectureNumber}` : `${m.type} ${groupNumber}`);
  // An existing meeting of this type to copy the room and instructor from: the sibling group's, or
  // (new lecture group) any of the course's
  const siblingOf = (detail, type) => detail?.slots.find((sl) => sl.type === type && (newLecture || sl.groupNumber === withGroup));

  // The lecture group the new group joins, in a course: the lecture its sibling group attends there
  const lectureGroupIn = (detail) =>
    newLecture ? lectureNumber : detail?.slots.find((sl) => sl.type !== 'Lecture' && sl.groupNumber === withGroup)?.lectureGroup;
  // What the new group's students attend in every course of this lecture group (its lectures), and the new meetings
  const studentsBusy = useMemo(() => {
    const busy = [];
    for (const d of details ?? []) {
      const lg = lectureGroupIn(d);
      for (const sl of d.slots) if (sl.type === 'Lecture' && sl.groupNumber === lg) busy.push({ day: sl.day, startTime: sl.startTime, what: `${d.course.code} Lecture ${lg}` });
    }
    return busy;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [details, withGroup]);

  const allNew = Object.entries(placed).flatMap(([offeringId, list]) => list.map((m) => ({ ...m, offeringId })));
  const codeOf = (id) => courses.find((o) => String(o.offeringId) === String(id))?.course.code ?? '';
  // Everything a new meeting at this time, room and instructor would clash with
  function clashesFor({ offeringId, key, day, startTime, room, instructorId }) {
    const out = [];
    for (const t of termSlots ?? []) {
      if (t.day !== day || t.startTime !== startTime) continue;
      if (sameRoom(room, t.room)) out.push(`Room "${t.room}" already occupied by "${t.courseCode} ${t.type} ${t.groupNumber}"`);
      if (instructorId && String(t.instructorId) === String(instructorId)) out.push(`${t.instructorName} teaches ${t.courseCode} ${t.type} ${t.groupNumber}`);
    }
    for (const b of studentsBusy) if (b.day === day && b.startTime === startTime) out.push(`Group ${groupNumber}'s students have ${b.what} then`);
    for (const m of allNew) {
      if (m.key === key || m.day !== day || m.startTime !== startTime) continue;
      out.push(`Group ${groupNumber}'s students have ${codeOf(m.offeringId)} ${m.type} then`);
      if (sameRoom(room, m.room)) out.push(`Room "${room.trim().toUpperCase()}" already taken by ${codeOf(m.offeringId)} ${m.type} ${groupNumber}`);
      if (instructorId && m.instructorId === instructorId) out.push(`The instructor teaches ${codeOf(m.offeringId)} ${m.type} ${groupNumber} then`);
    }
    return [...new Set(out)];
  }

  // The meetings a course needs for the new group (a tutorial and/or lab per its hours; with a new
  // lecture group, that lecture's meetings first)
  const needsOf = (o) => [
    ...(newLecture ? Array.from({ length: o.needs.Lecture ?? 0 }, (_, i) => ({ type: 'Lecture', key: `${o.offeringId}-Lec${i}` })) : []),
    ...Array.from({ length: o.needs.Tutorial }, (_, i) => ({ type: 'Tutorial', key: `${o.offeringId}-T${i}` })),
    ...Array.from({ length: o.needs.Lab }, (_, i) => ({ type: 'Lab', key: `${o.offeringId}-L${i}` })),
  ];
  const courseDone = (o) => {
    const mine = placed[o.offeringId] ?? [];
    return needsOf(o).every((n) => mine.some((m) => m.key === n.key)) && mine.every((m) => clashesFor({ ...m, offeringId: o.offeringId }).length === 0);
  };

  // Fill safe times: each unplaced meeting at the first time with no clash, its instructor and a room
  // like its sibling group's in that course
  function fillSafeTimes(o) {
    const d = detailOf(o.offeringId);
    if (!d) return;
    const list = [...(placed[o.offeringId] ?? [])];
    for (const need of needsOf(o)) {
      if (list.some((m) => m.key === need.key)) continue;
      const sibling = siblingOf(d, need.type);
      const instructorId = sibling?.instructor?._id ?? d.instructors[0]?._id ?? '';
      const room = sibling?.room ?? '';
      let chosen = null;
      for (const day of DAYS) {
        for (const p of PERIODS) {
          const draft = { offeringId: o.offeringId, key: need.key, type: need.type, day: day.key, startTime: p.startTime, room, instructorId };
          const pending = [...allNew.filter((m) => String(m.offeringId) !== String(o.offeringId)), ...list.map((m) => ({ ...m, offeringId: o.offeringId }))];
          const out = clashesWith(draft, pending);
          if (!out.length) { chosen = draft; break; }
        }
        if (chosen) break;
      }
      if (chosen) list.push({ ...chosen, maxCapacity: String(sibling?.maxCapacity ?? 25) });
    }
    setPlaced((pl) => ({ ...pl, [o.offeringId]: list }));
  }
  // clashesFor, against a given list of pending meetings (used while filling several at once)
  function clashesWith(draft, pending) {
    const saved = allNew;
    const out = [];
    for (const t of termSlots ?? []) {
      if (t.day !== draft.day || t.startTime !== draft.startTime) continue;
      if (sameRoom(draft.room, t.room) || (draft.instructorId && String(t.instructorId) === String(draft.instructorId))) out.push('term');
    }
    for (const b of studentsBusy) if (b.day === draft.day && b.startTime === draft.startTime) out.push('students');
    for (const m of pending.length ? pending : saved) if (m.key !== draft.key && m.day === draft.day && m.startTime === draft.startTime) out.push('new');
    return out;
  }

  // The steps: the group, one per course, then the review
  const steps = [
    { id: 'group', title: 'The group', done: Boolean(withGroup && groupNumber && courses.length) },
    ...courses.map((o) => ({ id: String(o.offeringId), title: o.course.code, done: courseDone(o) })),
    { id: 'review', title: 'Review', done: false },
  ];
  const current = steps[Math.min(step, steps.length - 1)];
  // A number the semester already uses would be refused on save: warned here, before the course steps
  const numberTaken = Boolean(groupNumber) && (semesterData?.usedGroupNumbers ?? []).includes(Number(groupNumber));
  const takenText = numberTaken
    ? `Group ${groupNumber} already exists in semester ${semester}: choose another number (the next free one is ${semesterData.nextGroupNumber}).`
    : '';
  // Why the first step's Next is disabled
  const groupReason = !semester
    ? 'Choose the semester first'
    : !semesterData
      ? 'Loading the semester’s courses…'
      : !semesterData.partition.length
        ? `No course of ${major} ${semester} has tutorial groups yet: create its first core course instead`
        : !groupNumber
          ? 'Enter the new group’s number'
          : numberTaken
            ? takenText
            : !courses.length
            ? 'No course to add the group to'
            : '';
  const currentCourse = courses.find((o) => String(o.offeringId) === current.id);
  const allPlaced = courses.length > 0 && courses.every(courseDone);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const result = await api.post('/course-offerings/add-group', {
        termId,
        major,
        semester: Number(semester),
        ...(newLecture ? { newLectureGroup: lectureNumber } : { withGroup }),
        groupNumber: Number(groupNumber),
        offerings: courses.map((o) => ({
          offeringId: o.offeringId,
          slots: (placed[o.offeringId] ?? []).map((m) => ({
            type: m.type,
            day: m.day,
            startTime: m.startTime,
            endTime: PERIODS.find((p) => p.startTime === m.startTime).endTime,
            room: m.room.trim(),
            instructorId: m.instructorId,
            maxCapacity: Number(m.maxCapacity) || 0,
          })),
        })),
      });
      toast.success(result.message);
      setDone(result);
    } catch (e) {
      setError(e);
    } finally {
      setSaving(false);
    }
  }

  async function removeGroup() {
    setSaving(true);
    setError(null);
    try {
      const result = await api.post('/course-offerings/remove-group', { termId, major, semester: Number(semester), groupNumber: Number(removing) });
      toast.success(result.message);
      setConfirmRemove(false);
      setRemoving('');
      navigate(`/admin/offerings?termId=${termId}`);
    } catch (e) {
      setError(e);
      setConfirmRemove(false);
    } finally {
      setSaving(false);
    }
  }

  const termName = (terms ?? []).find((t) => t._id === termId)?.name ?? '';
  const back = { to: `/admin/offerings${termId ? `?termId=${termId}` : ''}`, label: 'Course offerings' };
  const partition = semesterData?.partition ?? [];
  const allGroupNumbers = partition.flat();

  if (done) {
    return (
      <>
        <PageHeader title="Tutorial group added" back={back} />
        <Panel>
          <div className="stack">
            <Notice tone="success" title={done.message}>
              Group {done.groupNumber} now has its {done.lectureGroup ? `new lecture group ${done.lectureGroup}, ` : ''}tutorial and lab in:{' '}
              {done.offerings.map((o) => o.code).join(', ')}.
            </Notice>
            <Notice tone="warning" title={`Group ${done.groupNumber} has no students yet`}>
              Its students get these classes from a group timetable: create it in Templates (lecture group with tutorial group{' '}
              {done.groupNumber}) and assign the students there.
            </Notice>
            <div className="inline">
              <Button variant="primary" to={`/templates?termId=${termId}`}>
                Go to Templates
              </Button>
              <Button to={back.to}>Back to course offerings</Button>
            </div>
          </div>
        </Panel>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Add a tutorial group"
        subtitle={`Every core course of a major has the same groups in a semester, so a new group is added to all of them at once${termName ? ` · ${termName}` : ''}.`}
        back={back}
      />
      <FormStepper steps={steps} idPrefix="add-group-step" label="Add a tutorial group steps" current={step} onSelect={(i) => i < step && setStep(i)} />
      <ErrorNotice error={error} title="Not saved" />

      {current.id === 'group' && (
        <Panel title="1 · The group" description="Which semester and major, and the lecture group the new tutorial group joins.">
          <div className="stack">
            <div className="form-fields">
              <Field label="Major">
                <Select value={major} onChange={(e) => { setMajor(e.target.value); setQuery({ major: e.target.value }); }}>
                  {MAJORS.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Semester">
                <Select value={semester} onChange={(e) => { setSemester(e.target.value); setQuery({ semester: e.target.value }); }}>
                  <option value="">Choose…</option>
                  {SEMESTERS.map((n) => (
                    <option key={n} value={n}>
                      Semester {n}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            {loadError && <ErrorNotice error={loadError} />}
            {semester && !semesterData && !loadError && <Skeleton width="60%" />}
            {semesterData && !partition.length && (
              <Notice tone="info">
                No course of {major} {semester} has tutorial groups yet this term: the first core course you create sets them.
              </Notice>
            )}
            {semesterData && partition.length > 0 && (
              <>
                <p className="text-callout">
                  {major} {semester} has {partition.length} lecture group{partition.length === 1 ? '' : 's'} with {allGroupNumbers.length} tutorial
                  groups, set by <strong>{semesterData.setBy}</strong>.
                </p>
                <Field
                  label="The new group joins"
                  hint={
                    newLecture
                      ? `Every course gets a new Lecture ${lectureNumber} too, as many meetings a week as its lecture hours call for.`
                      : undefined
                  }
                >
                  <Select value={withGroup ?? ''} onChange={(e) => setWithGroup(e.target.value === 'new' ? 'new' : Number(e.target.value))}>
                    {partition.map((groups, i) => (
                      <option key={groups[0]} value={groups[0]}>
                        Lecture group {i + 1} (groups {rangesText(groups)})
                      </option>
                    ))}
                    <option value="new">A new lecture group (lecture group {semesterData.nextLectureGroup})</option>
                  </Select>
                </Field>
                <Field label="New group number" hint="The next free number of the semester.">
                  <Input type="number" min="1" value={groupNumber} onChange={(e) => setGroupNumber(e.target.value)} />
                </Field>
                {numberTaken && <Notice tone="warning">{takenText}</Notice>}
                <div className="stack-sm">
                  <p className="field-label">Courses that get it</p>
                  <ul className="add-group-courses">
                    {semesterData.offerings.map((o) => (
                      <li key={o.offeringId}>
                        <label>
                          <input
                            type="checkbox"
                            checked={o.required || optional.includes(String(o.offeringId))}
                            disabled={o.required}
                            onChange={(e) =>
                              setOptional((list) => (e.target.checked ? [...list, String(o.offeringId)] : list.filter((x) => x !== String(o.offeringId))))
                            }
                          />
                          <strong>{o.course.code}</strong> {o.course.name}
                        </label>
                        <span className="text-footnote text-secondary">
                          {o.required ? 'core: required' : `${o.course.courseType === 'huma' ? 'humanities' : 'elective'}: optional`}
                          {' · '}
                          {[o.needs.Tutorial && `${o.needs.Tutorial} tutorial`, o.needs.Lab && `${o.needs.Lab} lab`].filter(Boolean).join(' + ')} a week
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
                <details className="add-group-remove">
                  <summary>Remove a tutorial group instead</summary>
                  <div className="inline">
                    <Select value={removing} onChange={(e) => setRemoving(e.target.value)} aria-label="Group to remove">
                      <option value="">Choose a group…</option>
                      {allGroupNumbers.map((n) => (
                        <option key={n} value={n}>
                          Group {n}
                        </option>
                      ))}
                    </Select>
                    <Button variant="destructive" disabled={!removing} onClick={() => setConfirmRemove(true)}>
                      Remove from every course
                    </Button>
                  </div>
                </details>
              </>
            )}
            <div className="form-actions-inline">
              <WithReason reason={groupReason}>
                <Button variant="primary" disabled={!steps[0].done || numberTaken} onClick={() => setStep(1)}>
                  Next: place it in {courses[0]?.course.code ?? 'each course'}
                </Button>
              </WithReason>
            </div>
          </div>
        </Panel>
      )}

      {currentCourse && (
        <CourseStep
          key={currentCourse.offeringId}
          index={step}
          count={courses.length}
          offering={currentCourse}
          detail={detailOf(currentCourse.offeringId)}
          lectureGroup={lectureGroupIn(detailOf(currentCourse.offeringId))}
          groupNumber={groupNumber}
          labelOf={labelOf}
          newLecture={newLecture}
          needs={needsOf(currentCourse)}
          placed={placed[currentCourse.offeringId] ?? []}
          clashesFor={(m) => clashesFor({ ...m, offeringId: currentCourse.offeringId })}
          onPlaceAt={(day, startTime) => setPlacing({ offeringId: currentCourse.offeringId, day, startTime })}
          onFill={() => fillSafeTimes(currentCourse)}
          onClear={(key) => setPlaced((pl) => ({ ...pl, [currentCourse.offeringId]: (pl[currentCourse.offeringId] ?? []).filter((m) => m.key !== key) }))}
          done={courseDone(currentCourse)}
          onBack={() => setStep(step - 1)}
          onNext={() => setStep(step + 1)}
          nextLabel={step === courses.length ? 'Next: review' : `Next: ${courses[step]?.course.code}`}
        />
      )}

      {current.id === 'review' && (
        <Panel title="Review" description={`Group ${groupNumber} of ${major} ${semester}: saved in every course together, or not at all.`}>
          <div className="stack">
            <ul className="add-group-review">
              {courses.map((o) => (
                <li key={o.offeringId}>
                  <strong>{o.course.code}</strong> {o.course.name}
                  <span className="text-footnote text-secondary">
                    {(placed[o.offeringId] ?? []).map((m) => `${labelOf(m)}: ${timeText(m.day, m.startTime)} · ${m.room}`).join(' · ')}
                  </span>
                </li>
              ))}
            </ul>
            <div className="form-actions-inline">
              <Button onClick={() => setStep(step - 1)}>Back</Button>
              <WithReason reason={allPlaced ? '' : `Not ready: ${courses.filter((o) => !courseDone(o)).map((o) => o.course.code).join(', ')} still need their meetings placed without clashes`}>
                <Button variant="success" loading={saving} disabled={!allPlaced} onClick={save}>
                  Add group {groupNumber} to all {courses.length} course{courses.length === 1 ? '' : 's'}
                </Button>
              </WithReason>
            </div>
          </div>
        </Panel>
      )}

      {placing &&
        createPortal(
          <PlaceNewDialog
            course={courses.find((o) => String(o.offeringId) === String(placing.offeringId))}
            detail={detailOf(placing.offeringId)}
            groupNumber={groupNumber}
            labelOf={labelOf}
            siblingOf={siblingOf}
            needs={needsOf(courses.find((o) => String(o.offeringId) === String(placing.offeringId)))}
            placed={placed[placing.offeringId] ?? []}
            day={placing.day}
            startTime={placing.startTime}
            clashesFor={(m) => clashesFor({ ...m, offeringId: placing.offeringId })}
            onClose={() => setPlacing(null)}
            onPlace={(meeting) => {
              setPlaced((pl) => ({
                ...pl,
                [placing.offeringId]: [...(pl[placing.offeringId] ?? []).filter((m) => m.key !== meeting.key), meeting],
              }));
              setPlacing(null);
            }}
          />,
          document.body
        )}

      <ConfirmDialog
        open={confirmRemove}
        destructive
        title={`Remove group ${removing} from every course of ${major} ${semester}?`}
        confirmLabel="Remove group"
        loading={saving}
        onConfirm={removeGroup}
        onCancel={() => setConfirmRemove(false)}
        message="Its tutorials and labs are deleted from every course at once. Refused if any of them already has students."
      />
    </>
  );
}

// One course: its week (its lecture for this lecture group, the new group's meetings, empty times)
function CourseStep({ index, count, offering, detail, lectureGroup, groupNumber, labelOf, newLecture, needs, placed, clashesFor, onPlaceAt, onFill, onClear, done, onBack, onNext, nextLabel }) {
  const lectures = (detail?.slots ?? []).filter((sl) => sl.type === 'Lecture' && sl.groupNumber === lectureGroup);
  const missing = needs.filter((n) => !placed.some((m) => m.key === n.key));
  // Why Next is still disabled: what is left to place, and each clash with its reason
  const clashing = placed.map((m) => ({ m, clashes: clashesFor(m) })).filter((x) => x.clashes.length);
  const reasons = [
    ...(missing.length ? [`Still to place: ${missing.map((n) => labelOf(n)).join(', ')}`] : []),
    ...clashing.map(({ m, clashes }) => `${labelOf(m)} (${timeText(m.day, m.startTime)}) clashes: ${clashes.join('; ')}`),
  ];
  return (
    <Panel
      title={`Course ${index} of ${count}: ${offering.course.code} ${offering.course.name}`}
      description={
        newLecture
          ? `Place the new Lecture ${lectureGroup} and group ${groupNumber}'s ${needs.filter((n) => n.type !== 'Lecture').map((n) => n.type.toLowerCase()).join(' and ')}. Group ${groupNumber}'s students attend that lecture.`
          : `Place group ${groupNumber}'s ${needs.map((n) => n.type.toLowerCase()).join(' and ')}. Its students also attend Lecture ${lectureGroup ?? '?'} of this course.`
      }
    >
      <div className="stack">
        <div className="inline-between">
          <span className="text-footnote text-secondary">
            {missing.length ? 'Click an empty time, or let the app pick.' : 'Everything is placed.'}
          </span>
          <Button size="sm" onClick={onFill} disabled={!detail || !missing.length}>
            Fill safe times
          </Button>
        </div>
        {/* Why Next is disabled, right above the week */}
        {reasons.length > 0 && (
          <Notice tone="warning" title={`Before going on to ${nextLabel.replace(/^Next: /, '')}`}>
            <ul>
              {reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </Notice>
        )}
        <div className="week-scroll">
          <table className="week-table">
            <thead>
              <tr>
                <th scope="col" className="week-corner">
                  <span className="visually-hidden">Day</span>
                </th>
                {PERIODS.map((p) => (
                  <th scope="col" key={p.number}>
                    <span className="week-period-name">{ORDINALS[p.number - 1]}</span>
                    <span className="week-period-time tabular">
                      {p.startTime}–{p.endTime}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {DAYS.map((day) => (
                <tr key={day.key}>
                  <th scope="row">{day.label}</th>
                  {PERIODS.map((p) => {
                    const lecture = lectures.find((sl) => sl.day === day.key && sl.startTime === p.startTime);
                    const here = placed.filter((m) => m.day === day.key && m.startTime === p.startTime);
                    return (
                      <td key={p.number}>
                        <div className="planner-cell">
                          {lecture && (
                            <div className="week-slot week-slot-lecture">
                              <span className="week-slot-code">{offering.course.code}</span>
                              <span className="week-slot-meta">Lecture {lecture.groupNumber} · {lecture.room}</span>
                            </div>
                          )}
                          {here.map((m) => (
                            <div key={m.key} className={`week-slot week-slot-${m.type.toLowerCase()}${clashesFor(m).length ? ' planner-clash' : ''}`} title={clashesFor(m).join('\n')}>
                              <span className="week-slot-code">{offering.course.code}</span>
                              <span className="week-slot-meta">
                                {labelOf(m)} · {m.room}
                              </span>
                              <button type="button" className="add-group-unplace" onClick={() => onClear(m.key)}>
                                Unplace
                              </button>
                            </div>
                          ))}
                          {!lecture && missing.length > 0 && (
                            <button type="button" className="planner-add" onClick={() => onPlaceAt(day.key, p.startTime)}>
                              + Place here
                            </button>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="form-actions-inline">
          <Button onClick={onBack}>Back</Button>
          <WithReason reason={done ? '' : reasons.join('\n')}>
            <Button variant="primary" disabled={!done} onClick={onNext}>
              {nextLabel}
            </Button>
          </WithReason>
        </div>
      </div>
    </Panel>
  );
}

// Clicking an empty time in a course: which of the new group's meetings, instructor, room, seats; checked first
function PlaceNewDialog({ course, detail, groupNumber, labelOf, siblingOf, needs, placed, day, startTime, clashesFor, onClose, onPlace }) {
  const open = needs.filter((n) => !placed.some((m) => m.key === n.key));
  const [key, setKey] = useState(open[0]?.key ?? '');
  const need = needs.find((n) => n.key === key);
  const sibling = siblingOf(detail, need?.type);
  const [instructorId, setInstructorId] = useState(sibling?.instructor?._id ?? detail?.instructors[0]?._id ?? '');
  const [room, setRoom] = useState(sibling?.room ?? '');
  const [seats, setSeats] = useState(String(sibling?.maxCapacity ?? 25));
  const draft = need && { key, type: need.type, day, startTime, room, instructorId, maxCapacity: seats };
  const clashes = draft ? clashesFor(draft) : [];
  return (
    <div onSubmit={(e) => e.stopPropagation()}>
      <Dialog
        open
        title={`${course?.course.code}: group ${groupNumber} · ${timeText(day, startTime)}`}
        onClose={onClose}
        submitLabel="Place"
        onSubmit={() => onPlace(draft)}
        submitDisabled={!draft || !room.trim() || !instructorId || clashes.length > 0}
      >
        <div className="stack-sm">
          <Field label="Meeting">
            <Select value={key} onChange={(e) => setKey(e.target.value)}>
              {open.map((n) => (
                <option key={n.key} value={n.key}>
                  {labelOf(n)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Instructor">
            <Select value={instructorId} onChange={(e) => setInstructorId(e.target.value)}>
              <option value="">Choose…</option>
              {(detail?.instructors ?? []).map((i) => (
                <option key={i._id} value={i._id}>
                  {i.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="form-fields">
            <Field label="Room">
              <Input value={room} onChange={(e) => setRoom(e.target.value)} placeholder="e.g. C7.203" autoFocus />
            </Field>
            <Field label="Seats">
              <Input type="number" min="0" value={seats} onChange={(e) => setSeats(e.target.value)} />
            </Field>
          </div>
          {clashes.length ? (
            <Notice tone="danger" title="Clash">
              <ul>
                {clashes.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </Notice>
          ) : (
            <Notice tone="success">No clash with the rooms, the instructors or the group&apos;s other classes.</Notice>
          )}
        </div>
      </Dialog>
    </div>
  );
}
