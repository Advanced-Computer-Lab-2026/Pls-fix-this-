// Reqs 28, 29: build or change one group of a template.
//   kind "lecture":  a lecture group, its number and the lecture group of each course
//   kind "tutorial": a tutorial group under a lecture group, its number and the tutorial and lab
//                    group of each course; when editing it can also be published
// Only slots of published offerings open to the major and semester are offered (the server's
// list). Each course's groups are shown as cards to pick from, with their meetings, seats and any
// clash with what is already chosen; "Fill the rest" picks clash-free groups for the courses left.
// The week is previewed while choosing. The server checks everything on save; what it refuses
// (a clash, a missing meeting, too few seats) is shown above the choices.
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges.jsx';
import { usePageTitle } from '../../components/layout/PageTitle.jsx';
import { Button, Field, Icon, NextSteps, Spinner, StatusBadge, useToast } from '../../components/ui';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import { GROUP_STATUSES, autoPick, clashOf, coursesOf, groupName, meetingText, pickKey, pickedSlots, picksOf, sameIds, scopeSearch, slotLabel } from './templateFields.js';
import './templates.css';

const TYPES = { lecture: ['Lecture'], tutorial: ['Tutorial', 'Lab'] };
const testKey = (courseCode, type) => `builder-pick-${courseCode.replace(/\s+/g, '')}-${type}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// One course and type: a card per group to choose from, and "Not in this group"
function GroupChoices({ course, type, value, onChange, others }) {
  const name = pickKey({ courseCode: course.courseCode, type });
  return (
    <fieldset className="pick-type" data-testid={testKey(course.courseCode, type)}>
      <legend className="pick-type-name">{type}</legend>
      <div className="pick-options">
        {course.types[type].map((group) => {
          const checked = value === String(group.groupNumber);
          const clash = clashOf(group, others);
          const full = group.seats === 0;
          return (
            <label key={group.groupNumber} className={`pick-option ${checked ? 'is-checked' : ''} ${clash ? 'has-clash' : ''}`}>
              <input type="radio" name={name} value={String(group.groupNumber)} checked={checked} onChange={() => onChange(String(group.groupNumber))} />
              <span className="pick-option-body">
                <span className="pick-option-head">
                  <span className="pick-option-title">
                    {type} {group.groupNumber}
                  </span>
                  {group.seats != null && (
                    <span className={`pick-seats tabular ${full ? 'is-full' : ''}`}>{full ? 'Full' : `${group.seats} seats left`}</span>
                  )}
                </span>
                {group.slots.map((slot) => (
                  <span key={slot.slotId} className="pick-meeting tabular">
                    {meetingText(slot)}
                  </span>
                ))}
                {clash && (
                  <span className="pick-clash">
                    <Icon name="alert" size={14} /> Same time as {slotLabel(clash)}
                  </span>
                )}
              </span>
            </label>
          );
        })}
        <label className={`pick-option pick-none ${!value ? 'is-checked' : ''}`}>
          <input type="radio" name={name} value="" checked={!value} onChange={() => onChange('')} />
          <span className="pick-option-body">
            <span className="pick-option-title">Not in this group</span>
          </span>
        </label>
      </div>
    </fieldset>
  );
}

export function TemplateBuilderPage({ kind }) {
  const { lectureGroupId, tutorialGroupId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [query] = useQueryState();
  const { termId, major, semester } = query;
  const isLecture = kind === 'lecture';
  const editing = isLecture ? Boolean(lectureGroupId) : Boolean(tutorialGroupId);
  const listUrl = `/templates${termId && major && semester ? scopeSearch({ termId, major, semester }) : ''}`;

  const [loaded, setLoaded] = useState(null); // { lectureGroup, tutorialGroup, available, current, taken, siblings, freeCount }
  const [loadError, setLoadError] = useState('');
  const [number, setNumber] = useState('');
  const [picks, setPicks] = useState({});
  const [unplaced, setUnplaced] = useState([]); // what "Fill the rest" could not place
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  // What just happened to this group, so the page can offer what usually follows:
  // 'created' (a new tutorial group lands here) and then 'published'
  const location = useLocation();
  const [justDone, setJustDone] = useState(location.state?.created ? 'created' : null);
  // The same page component is reused when moving from "new" to the created group: follow the arrival
  useEffect(() => {
    setJustDone(location.state?.created ? 'created' : null);
  }, [location.key, location.state]);

  useEffect(() => {
    if (!termId || !major || !semester) {
      setLoadError('Open this screen from the Templates list, so the term, major and semester are known.');
      return undefined;
    }
    let cancelled = false;
    const scope = { termId, major, semester };
    Promise.all([
      api.get('/lecture-groups', scope),
      api.get('/slots/available', isLecture ? { ...scope, type: 'Lecture' } : scope),
      editing ? api.get('/template-groups/free-periods', scope) : null,
    ])
      .then(([templates, { slots }, free]) => {
        if (cancelled) return;
        const groups = templates.lectureGroups;
        const lectureGroup = isLecture
          ? groups.find((group) => group.lectureGroupId === lectureGroupId) ?? null
          : groups.find((group) => (tutorialGroupId ? group.tutorialGroups.some((t) => t.tutorialGroupId === tutorialGroupId) : group.lectureGroupId === lectureGroupId)) ?? null;
        const tutorialGroup = lectureGroup?.tutorialGroups.find((group) => group.tutorialGroupId === tutorialGroupId) ?? null;
        if ((!isLecture || editing) && !lectureGroup) {
          setLoadError(`This ${isLecture ? 'lecture' : 'tutorial'} group is not among the templates of ${major} semester ${semester} in this term.`);
          return;
        }
        const current = (isLecture ? lectureGroup?.slots : tutorialGroup?.slots) ?? [];
        // What can be chosen: the server's list, plus the group's own slots in case one is no
        // longer offered (its offering was unpublished), so it stays visible until replaced
        // A slot belongs to one group only: slots another group's template already has are not offered.
        //   - a tutorial or lab section seats one group, whatever its major: taken once any template has it;
        //   - a lecture is shared by majors (CSEN 301 Lecture 2 can be in the CSEN and the DMET lecture
        //     group), so it is only taken when another lecture group of THIS major and semester has it.
        const own = new Set(current.map((slot) => slot.slotId));
        const ofKind = slots.filter((slot) => TYPES[kind].includes(slot.type));
        const otherLectureGroups = groups.filter((group) => group.lectureGroupId !== lectureGroup?.lectureGroupId);
        const lectureHolder = new Map(otherLectureGroups.flatMap((group) => group.slots.map((slot) => [slot.slotId, `Lecture group ${group.lectureGroupNum}`])));
        const holderOf = (slot) => (isLecture ? lectureHolder.get(slot.slotId) : slot.usedBy) ?? null;
        const offered = ofKind.filter((slot) => !holderOf(slot) || own.has(slot.slotId));
        const known = new Set(offered.map((slot) => slot.slotId));
        const available = [...offered, ...current.filter((slot) => !known.has(slot.slotId))];
        // Shown under "Why are some slots missing?": every slot left out, and the group that has it
        const taken = ofKind.filter((slot) => holderOf(slot) && !own.has(slot.slotId)).map((slot) => ({ slot, holder: holderOf(slot) }));

        // The number suggested for a new group. Tutorial groups are counted across the lecture groups
        // of the major and semester: lecture group 1 has T1-T10, so lecture group 2 starts at T11
        const siblings = isLecture
          ? otherLectureGroups.map((group) => group.lectureGroupNum)
          : groups.flatMap((group) => group.tutorialGroups.filter((tutorial) => tutorial.tutorialGroupId !== tutorialGroupId).map((tutorial) => tutorial.tutorialNum));
        const freeGroup = free?.lectureGroups.find((group) => group.lectureGroupId === lectureGroup?.lectureGroupId);
        const freePeriods = isLecture ? freeGroup?.freePeriods : freeGroup?.tutorialGroups.find((group) => group.tutorialGroupId === tutorialGroupId)?.freePeriods;

        setLoaded({ lectureGroup, tutorialGroup, available, current, taken, siblings, freeCount: freePeriods?.length ?? null });
        setNumber(String(editing ? (isLecture ? lectureGroup.lectureGroupNum : tutorialGroup.tutorialNum) : Math.max(0, ...siblings) + 1));
        setPicks(picksOf(current));
      })
      .catch((err) => !cancelled && setLoadError(err.message));
    return () => {
      cancelled = true;
    };
  }, [termId, major, semester, kind, isLecture, editing, lectureGroupId, tutorialGroupId]);

  // A tutorial or lab group belongs to one lecture group of its course: offer only the groups of
  // the lecture this template's lecture group contains
  const courses = useMemo(() => {
    if (!loaded) return [];
    const lectureOf = new Map((loaded.lectureGroup?.slots ?? []).map((slot) => [slot.courseCode, slot.groupNumber]));
    const fits = (slot) => isLecture || !lectureOf.has(slot.courseCode) || slot.lectureGroup == null || slot.lectureGroup === lectureOf.get(slot.courseCode);
    return coursesOf(loaded.available.filter(fits));
  }, [loaded, isLecture]);

  // Derived from what is loaded; computed before any early return so the guard below always runs
  const chosen = loaded ? pickedSlots(loaded.available, picks) : [];
  const chosenIds = chosen.map((slot) => slot.slotId);
  const currentNumber = loaded && editing ? (isLecture ? loaded.lectureGroup.lectureGroupNum : loaded.tutorialGroup.tutorialNum) : null;
  const numberChanged = Number(number) !== currentNumber;
  const slotsChanged = loaded ? !sameIds(chosenIds, loaded.current.map((slot) => slot.slotId)) : false;
  // The breadcrumb names the group being edited ("L1/T1", "Lecture group 2") instead of "Details"
  usePageTitle(loaded && editing ? (isLecture ? `Lecture group ${loaded.lectureGroup.lectureGroupNum}` : loaded.tutorialGroup.group) : null);
  const leaveDialog = useUnsavedChanges(Boolean(loaded) && !saving && (editing ? numberChanged || slotsChanged : chosenIds.length > 0));

  const back = (
    <Link to={listUrl} className="template-back" data-testid="builder-back">
      <Icon name="chevronLeft" size={16} /> Schedule templates
    </Link>
  );

  if (loadError) {
    return (
      <div className="page" data-testid="builder-page">
        {back}
        <p className="notice notice-danger" data-testid="builder-load-error">
          {loadError}
        </p>
      </div>
    );
  }
  if (!loaded) return <Spinner fullPage />;

  const { lectureGroup, tutorialGroup, taken } = loaded;
  const students = isLecture
    ? (lectureGroup?.tutorialGroups ?? []).reduce((sum, group) => sum + group.studentCount, 0)
    : tutorialGroup?.studentCount ?? 0;
  // The meetings every student of the group has anyway: a tutorial group also attends its lectures
  const fixed = isLecture ? [] : lectureGroup.slots;
  // The week the group's students get
  const preview = [...fixed, ...chosen];
  const label = isLecture ? 'lecture group' : 'tutorial group';
  const title = editing
    ? isLecture
      ? `Lecture group ${lectureGroup.lectureGroupNum}`
      : `Tutorial group ${tutorialGroup.group}`
    : isLecture
      ? 'New lecture group'
      : `New tutorial group under lecture group ${lectureGroup.lectureGroupNum}`;
  const status = tutorialGroup ? GROUP_STATUSES[tutorialGroup.status] : null;

  const numberValid = Number.isInteger(Number(number)) && Number(number) >= 1;
  const numberTaken = numberValid && loaded.siblings.includes(Number(number));
  const resultName = numberValid ? groupName(isLecture, lectureGroup?.lectureGroupNum, number) : '';
  // Courses with at least one type chosen, and meetings that collide with another chosen one
  const coursesIn = courses.filter((course) => TYPES[kind].some((type) => picks[pickKey({ courseCode: course.courseCode, type })])).length;
  const clashCount = preview.filter((slot, index) => preview.some((other, j) => j !== index && other.day === slot.day && other.startTime === slot.startTime)).length;
  const fillable = courses.some((course) => TYPES[kind].some((type) => course.types[type] && !picks[pickKey({ courseCode: course.courseCode, type })]));
  const canSave = numberValid && !numberTaken && chosenIds.length > 0 && (!editing || numberChanged || slotsChanged);

  const checklist = [
    { key: 'number', done: numberValid && !numberTaken, text: numberTaken ? `${resultName} already exists` : resultName || 'Group number' },
    { key: 'courses', done: chosenIds.length > 0, text: courses.length ? `${coursesIn} of ${plural(courses.length, 'course')}` : 'Nothing to choose' },
  ];

  const setPick = (key) => (value) => {
    setPicks((now) => ({ ...now, [key]: value }));
    setUnplaced([]);
  };

  function fillTheRest() {
    const result = autoPick(courses, TYPES[kind], picks, fixed);
    setPicks(result.picks);
    setUnplaced(result.unplaced);
  }

  async function handleSave(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    const numberKey = isLecture ? 'lectureGroupNum' : 'tutorialNum';
    try {
      if (editing) {
        const changes = { ...(numberChanged ? { [numberKey]: Number(number) } : {}), ...(slotsChanged ? { slotIds: chosenIds } : {}) };
        const result = isLecture ? await api.patch(`/lecture-groups/${lectureGroupId}`, changes) : await api.patch(`/tutorial-groups/${tutorialGroupId}`, changes);
        const updated = (result.lectureGroup ?? result.tutorialGroup).studentsUpdated;
        toast.success(`Saved${updated ? `; ${updated} student schedule${updated === 1 ? '' : 's'} updated` : ''}`);
      } else if (isLecture) {
        const { lectureGroup: created } = await api.post('/lecture-groups', { termId, major, semester: Number(semester), lectureGroupNum: Number(number), slotIds: chosenIds });
        toast.success(`Lecture group ${number} created`);
        // The list then offers the next step: a tutorial group under it
        navigate(listUrl, { state: { createdLectureGroup: { id: created.lectureGroupId, num: created.lectureGroupNum } } });
        return;
      } else {
        const { tutorialGroup: created } = await api.post('/tutorial-groups', { lectureGroupId, tutorialNum: Number(number), slotIds: chosenIds });
        toast.success(`Tutorial group ${created.group} created as a draft`);
        // Straight to the new group, where publishing it (the next step) is one click
        navigate(`/templates/tutorial-groups/${created.tutorialGroupId}${scopeSearch({ termId, major, semester })}`, { state: { created: true } });
        return;
      }
      navigate(listUrl);
    } catch (err) {
      setError(err.message);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  }

  // Req 29: a group must be published before students can be assigned to it
  async function handleStatus() {
    const next = tutorialGroup.status === 'Published' ? 'Draft' : 'Published';
    setPublishing(true);
    setError('');
    try {
      const { tutorialGroup: updated } = await api.patch(`/tutorial-groups/${tutorialGroupId}`, { status: next });
      setLoaded((now) => ({ ...now, tutorialGroup: { ...now.tutorialGroup, status: updated.status } }));
      toast.success(next === 'Published' ? `${updated.group} published` : `${updated.group} is a draft again`);
      setJustDone(next === 'Published' ? 'published' : null);
    } catch (err) {
      setError(err.message);
    } finally {
      setPublishing(false);
    }
  }

  const takenList = taken.length > 0 && (
    <details className="builder-taken" data-testid="builder-taken">
      <summary>
        {plural(taken.length, 'slot')} {taken.length === 1 ? 'is' : 'are'} already in another group's timetable, so {taken.length === 1 ? 'it is' : 'they are'} not offered here
      </summary>
      <ul>
        {taken.map(({ slot, holder }) => (
          <li key={slot.slotId}>
            <span className="tabular">{slotLabel(slot)}</span> <span className="muted">· {meetingText(slot)} · in {holder}</span>
          </li>
        ))}
      </ul>
    </details>
  );

  return (
    <div className="page" data-testid="builder-page">
      {back}
      <header className="page-header">
        <div>
          <h1>{title}</h1>
          <p>
            {major} semester {semester}
            {!isLecture && ` · lecture group ${lectureGroup.lectureGroupNum}`}{' '}
            {status && <StatusBadge status={status.label} tone={status.tone} testId="builder-status" />}
          </p>
        </div>
        {tutorialGroup && (
          <Button
            variant={tutorialGroup.status === 'Published' ? 'secondary' : 'primary'}
            onClick={handleStatus}
            loading={publishing}
            disabled={slotsChanged || numberChanged}
            title={slotsChanged || numberChanged ? 'Save your changes first' : undefined}
            testId="builder-publish"
          >
            {tutorialGroup.status === 'Published' ? 'Back to draft' : 'Publish group'}
          </Button>
        )}
      </header>

      {editing && students > 0 && (
        <p className="notice notice-warning" data-testid="builder-students-warning">
          {students} student{students === 1 ? ' is' : 's are'} assigned to {isLecture ? 'the tutorial groups under this lecture group' : 'this group'}. A change of
          slots reaches every one of their schedules as soon as you save.
        </p>
      )}

      <form className="panel stack template-form" onSubmit={handleSave} noValidate data-testid="builder-form">
        {justDone === 'created' && tutorialGroup?.status !== 'Published' && (
          <NextSteps
            title={`${tutorialGroup.group} created as a draft`}
            onDismiss={() => setJustDone(null)}
            testId="builder-next"
            steps={[
              { onClick: handleStatus, disabled: publishing, label: `Publish ${tutorialGroup.group}`, hint: 'Students can only be assigned to a published group', primary: true, testId: 'builder-next-publish' },
              { to: `/templates/lecture-groups/${lectureGroup.lectureGroupId}/tutorial-groups/new${scopeSearch({ termId, major, semester })}`, label: 'Add another tutorial group', hint: `Under lecture group ${lectureGroup.lectureGroupNum}` },
              { to: listUrl, label: 'Back to the templates', hint: `${major} semester ${semester}` },
            ]}
          />
        )}
        {justDone === 'published' && tutorialGroup && (
          <NextSteps
            title={`${tutorialGroup.group} is published`}
            onDismiss={() => setJustDone(null)}
            testId="builder-next-published"
            steps={[
              { to: `/templates/assign?${new URLSearchParams({ termId, groupId: tutorialGroupId })}`, label: `Assign students to ${tutorialGroup.group}`, hint: 'Each gets this timetable as their schedule', primary: true, testId: 'builder-next-assign' },
              { to: `/templates/lecture-groups/${lectureGroup.lectureGroupId}/tutorial-groups/new${scopeSearch({ termId, major, semester })}`, label: 'Add another tutorial group', hint: `Under lecture group ${lectureGroup.lectureGroupNum}` },
              { to: listUrl, label: 'Back to the templates', hint: `${major} semester ${semester}` },
            ]}
          />
        )}

        {error && (
          <p role="alert" className="notice notice-danger" data-testid="builder-error">
            {error}
          </p>
        )}

        <fieldset className="template-group">
          <legend>
            <span className="form-step">1</span> Group number
          </legend>
          <div className="template-number">
            <Field
              type="number"
              min="1"
              step="1"
              label={isLecture ? 'Lecture group number' : 'Tutorial group number'}
              hint={
                numberTaken
                  ? undefined
                  : isLecture
                    ? 'Suggested: the next free number.'
                    : `Students see it as ${resultName || 'L1/T1'}. Tutorial numbers run on across lecture groups.`
              }
              error={numberTaken ? `${resultName} already exists. Choose another number.` : undefined}
              value={number}
              onChange={(event) => setNumber(event.target.value)}
              testId="builder-number"
            />
          </div>
        </fieldset>

        <fieldset className="template-group">
          <legend>
            <span className="form-step">2</span> {isLecture ? 'Lectures' : 'Tutorials and labs'}
          </legend>
          {courses.length === 0 ? (
            <div className="builder-empty" data-testid="builder-none">
              <p className="builder-empty-title">Nothing left to choose for {isLecture ? 'this lecture group' : 'this tutorial group'}</p>
              <p className="muted">
                {taken.length > 0
                  ? `Every ${isLecture ? 'lecture' : 'tutorial and lab'} slot open to ${major} semester ${semester}${isLecture ? '' : ` under lecture group ${lectureGroup.lectureGroupNum}`} is already in a group. To build another one, ask an administrator to add ${isLecture ? 'lecture' : 'tutorial or lab'} groups to the offerings.`
                  : `Only slots of published offerings open to ${major} semester ${semester} can be used, and there are none yet. An administrator creates and publishes the offerings first.`}
              </p>
              {takenList}
              <div>
                <Button variant="secondary" onClick={() => navigate(listUrl)} testId="builder-empty-back">
                  Back to the templates
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="builder-tools">
                <p className="field-hint">
                  Choose one {isLecture ? 'lecture group' : 'tutorial and lab group'} per course. Groups that would meet at the same time as something already chosen are
                  marked.
                </p>
                {fillable && (
                  <Button variant="secondary" size="sm" onClick={fillTheRest} testId="builder-fill">
                    Fill the rest without clashes
                  </Button>
                )}
              </div>
              {unplaced.length > 0 && (
                <p className="notice notice-warning" data-testid="builder-unplaced">
                  No clash-free group with free seats for {unplaced.join(', ')}. Choose one by hand, or leave {unplaced.length === 1 ? 'it' : 'them'} out.
                </p>
              )}
              <div className="template-picks">
                {courses.map((course) => (
                  <div className="template-pick" key={course.courseCode} data-testid="builder-course" data-code={course.courseCode}>
                    <p className="template-pick-course">
                      <span className="tabular template-code">{course.courseCode}</span> {course.courseName}
                    </p>
                    <div className="template-pick-types">
                      {TYPES[kind]
                        .filter((type) => course.types[type])
                        .map((type) => {
                          const key = pickKey({ courseCode: course.courseCode, type });
                          // Everything else in the week: what this course and type is checked against
                          const others = [...fixed, ...chosen.filter((slot) => pickKey(slot) !== key)];
                          return <GroupChoices key={type} course={course} type={type} value={picks[key] ?? ''} onChange={setPick(key)} others={others} />;
                        })}
                    </div>
                  </div>
                ))}
              </div>
              {takenList}
            </>
          )}
        </fieldset>

        <fieldset className="template-group">
          <legend>
            <span className="form-step">3</span> The week {isLecture ? 'of this lecture group' : `students of ${resultName || 'this group'} get`}
          </legend>
          <p className="field-hint">
            {preview.length === 0 ? 'Choose groups above to see them here.' : plural(preview.length, 'meeting')}
            {!isLecture && ` · with the lectures of lecture group ${lectureGroup.lectureGroupNum}, which every student of this group attends`}
            {editing && loaded.freeCount != null && !slotsChanged && (
              <span data-testid="builder-free"> · {loaded.freeCount} of 30 periods of the week are free in this group</span>
            )}
          </p>
          <WeeklySchedule slots={preview} testId="builder-week" />
        </fieldset>

        <div className="savebar" data-testid="builder-savebar">
          <ul className="savebar-checklist" aria-label="Before saving">
            {checklist.map((item) => (
              <li key={item.key} className={item.done ? 'is-done' : 'is-missing'}>
                <Icon name={item.done ? 'check' : 'alert'} size={14} />
                {item.text}
              </li>
            ))}
            {clashCount > 0 && (
              <li className="is-warning" data-testid="builder-clashes">
                <Icon name="alert" size={14} />
                {plural(clashCount, 'meeting')} at the same time
              </li>
            )}
          </ul>
          <div className="row">
            <Button variant="ghost" onClick={() => navigate(listUrl)} testId="builder-cancel">
              Cancel
            </Button>
            <Button type="submit" loading={saving} disabled={!canSave} testId="builder-save">
              {editing ? 'Save changes' : resultName ? `Create ${resultName}` : `Create ${label}`}
            </Button>
          </div>
        </div>
      </form>
      {leaveDialog}
    </div>
  );
}
