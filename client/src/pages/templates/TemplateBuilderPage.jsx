// Reqs 28, 29: build or change one group of a template.
//   kind "lecture":  a lecture group, its number and the lecture group of each course
//   kind "tutorial": a tutorial group under a lecture group, its number and the tutorial and lab
//                    group of each course; when editing it can also be published
// Only slots of published offerings open to the major and semester are offered (the server's
// list). The week is previewed while choosing. The server checks everything on save; what it
// refuses (a clash, a missing meeting, too few seats) is shown next to the choices.
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { Button, Field, Icon, Spinner, StatusBadge, useToast } from '../../components/ui';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import { GROUP_STATUSES, coursesOf, groupText, pickKey, pickedSlots, picksOf, sameIds, scopeSearch } from './templateFields.js';
import './templates.css';

const TYPES = { lecture: ['Lecture'], tutorial: ['Tutorial', 'Lab'] };
const testKey = (courseCode, type) => `builder-pick-${courseCode.replace(/\s+/g, '')}-${type}`;

export function TemplateBuilderPage({ kind }) {
  const { lectureGroupId, tutorialGroupId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [query] = useQueryState();
  const { termId, major, semester } = query;
  const isLecture = kind === 'lecture';
  const editing = isLecture ? Boolean(lectureGroupId) : Boolean(tutorialGroupId);
  const listUrl = `/templates${termId && major && semester ? scopeSearch({ termId, major, semester }) : ''}`;

  const [loaded, setLoaded] = useState(null); // { lectureGroup, tutorialGroup, available, freeCount }
  const [loadError, setLoadError] = useState('');
  const [number, setNumber] = useState('');
  const [picks, setPicks] = useState({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);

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
        const lecturesHere = new Set(
          groups.filter((group) => group.lectureGroupId !== lectureGroup?.lectureGroupId).flatMap((group) => group.slots.map((slot) => slot.slotId))
        );
        const taken = (slot) => (isLecture ? lecturesHere.has(slot.slotId) : Boolean(slot.usedBy));
        const offered = ofKind.filter((slot) => !taken(slot) || own.has(slot.slotId));
        const known = new Set(offered.map((slot) => slot.slotId));
        const available = [...offered, ...current.filter((slot) => !known.has(slot.slotId))];
        const takenCount = ofKind.length - offered.length;

        // The number suggested for a new group. Tutorial groups are counted across the lecture groups
        // of the major and semester: lecture group 1 has T1-T10, so lecture group 2 starts at T11
        const siblings = isLecture
          ? groups.map((group) => group.lectureGroupNum)
          : groups.flatMap((group) => group.tutorialGroups.map((tutorial) => tutorial.tutorialNum));
        const freeGroup = free?.lectureGroups.find((group) => group.lectureGroupId === lectureGroup?.lectureGroupId);
        const freePeriods = isLecture ? freeGroup?.freePeriods : freeGroup?.tutorialGroups.find((group) => group.tutorialGroupId === tutorialGroupId)?.freePeriods;

        setLoaded({ lectureGroup, tutorialGroup, available, current, takenCount, freeCount: freePeriods?.length ?? null });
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

  const { lectureGroup, tutorialGroup, available, current } = loaded;
  const chosen = pickedSlots(available, picks);
  const chosenIds = chosen.map((slot) => slot.slotId);
  const currentNumber = editing ? (isLecture ? lectureGroup.lectureGroupNum : tutorialGroup.tutorialNum) : null;
  const numberChanged = Number(number) !== currentNumber;
  const slotsChanged = !sameIds(chosenIds, current.map((slot) => slot.slotId));
  const students = isLecture
    ? (lectureGroup?.tutorialGroups ?? []).reduce((sum, group) => sum + group.studentCount, 0)
    : tutorialGroup?.studentCount ?? 0;
  // The week the group's students get: a tutorial group also attends its lecture group's lectures
  const preview = isLecture ? chosen : [...lectureGroup.slots, ...chosen];
  const label = isLecture ? 'lecture group' : 'tutorial group';
  const title = editing
    ? isLecture
      ? `Lecture group ${lectureGroup.lectureGroupNum}`
      : `Tutorial group ${tutorialGroup.group}`
    : isLecture
      ? 'New lecture group'
      : `New tutorial group under lecture group ${lectureGroup.lectureGroupNum}`;
  const status = tutorialGroup ? GROUP_STATUSES[tutorialGroup.status] : null;
  const canSave = Number(number) >= 1 && chosenIds.length > 0 && (!editing || numberChanged || slotsChanged);

  const setPick = (key) => (event) => setPicks((now) => ({ ...now, [key]: event.target.value }));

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
        await api.post('/lecture-groups', { termId, major, semester: Number(semester), lectureGroupNum: Number(number), slotIds: chosenIds });
        toast.success(`Lecture group ${number} created`);
      } else {
        const { tutorialGroup: created } = await api.post('/tutorial-groups', { lectureGroupId, tutorialNum: Number(number), slotIds: chosenIds });
        toast.success(`Tutorial group ${created.group} created as a draft`);
      }
      navigate(listUrl);
    } catch (err) {
      setError(err.message);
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
    } catch (err) {
      setError(err.message);
    } finally {
      setPublishing(false);
    }
  }

  return (
    <div className="page" data-testid="builder-page">
      {back}
      <header className="page-header">
        <div>
          <h1>{title}</h1>
          <p>
            {major} semester {semester}{' '}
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
        <p className="notice" data-testid="builder-students-warning">
          {students} student{students === 1 ? ' is' : 's are'} assigned to {isLecture ? 'the tutorial groups under this lecture group' : 'this group'}. A change of
          slots reaches every one of their schedules as soon as you save.
        </p>
      )}

      <form className="panel stack template-form" onSubmit={handleSave} data-testid="builder-form">
        <div className="template-number">
          <Field
            type="number"
            min="1"
            step="1"
            label={isLecture ? 'Lecture group number' : 'Tutorial group number'}
            value={number}
            onChange={(event) => setNumber(event.target.value)}
            required
            testId="builder-number"
          />
        </div>

        <fieldset className="template-group">
          <legend>{isLecture ? 'Lectures' : 'Tutorials and labs'}</legend>
          {error && (
            <p role="alert" className="notice notice-danger" data-testid="builder-error">
              {error}
            </p>
          )}
          {loaded.takenCount > 0 && (
            <p className="field-hint" data-testid="builder-taken">
              {loaded.takenCount} slot{loaded.takenCount === 1 ? ' is' : 's are'} already in another group's timetable and {loaded.takenCount === 1 ? 'is' : 'are'} not
              offered here.
            </p>
          )}
          {courses.length === 0 ? (
            <p className="notice" data-testid="builder-none">
              {loaded.takenCount > 0
                ? `Every ${isLecture ? 'lecture' : 'tutorial and lab'} slot open to ${major} semester ${semester} is already in a group. An administrator adds more groups to the offerings.`
                : `No ${isLecture ? 'lecture' : 'tutorial or lab'} slots can be used yet: only published offerings open to ${major} semester ${semester} are offered.`}
            </p>
          ) : (
            <div className="template-picks">
              {courses.map((course) => (
                <div className="template-pick" key={course.courseCode} data-testid="builder-course" data-code={course.courseCode}>
                  <p className="template-pick-course">
                    <span className="tabular template-code">{course.courseCode}</span> {course.courseName}
                  </p>
                  {TYPES[kind]
                    .filter((type) => course.types[type])
                    .map((type) => (
                      <Field
                        key={type}
                        as="select"
                        label={`${type} group`}
                        options={[{ value: '', label: 'Not in this group' }, ...course.types[type].map((group) => ({ value: String(group.groupNumber), label: groupText(group) }))]}
                        value={picks[pickKey({ courseCode: course.courseCode, type })] ?? ''}
                        onChange={setPick(pickKey({ courseCode: course.courseCode, type }))}
                        testId={testKey(course.courseCode, type)}
                      />
                    ))}
                </div>
              ))}
            </div>
          )}
        </fieldset>

        <div className="stack">
          <h2>
            Week preview <span className="muted">({preview.length} meeting{preview.length === 1 ? '' : 's'})</span>
          </h2>
          {!isLecture && <p className="field-hint">With the lectures of lecture group {lectureGroup.lectureGroupNum}, which every student of this group attends.</p>}
          {editing && loaded.freeCount != null && !slotsChanged && (
            <p className="field-hint" data-testid="builder-free">
              {loaded.freeCount} of 30 periods of the week are free in this group.
            </p>
          )}
          <WeeklySchedule slots={preview} testId="builder-week" />
        </div>

        <div className="row">
          <Button type="submit" loading={saving} disabled={!canSave} testId="builder-save">
            {editing ? 'Save changes' : `Create ${label}`}
          </Button>
          <Button variant="ghost" onClick={() => navigate(listUrl)} testId="builder-cancel">
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
}
