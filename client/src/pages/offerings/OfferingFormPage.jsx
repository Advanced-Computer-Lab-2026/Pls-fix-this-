// Req 22: create a course offering with its lecture, tutorial and lab slots. The server owns the
// rules (rooms, instructors, the course's hours); its message is shown in full. An offering only
// says which sections exist: which students attend which is decided in the schedule templates. A new
// offering is always a draft; whatever the server only warns about is shown on the details page.
// The form is numbered in the order things depend on each other (term, course, people, groups,
// slots), and a bar along the bottom keeps Create in reach with a checklist of what is missing.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { Button, Field, Icon, Spinner, useToast } from '../../components/ui';
import { TermPicker } from '../../components/schedule/TermPicker.jsx';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import {
  DAYS, MAJORS, PERIODS, SEMESTERS, SLOT_TYPES, courseOptionGroups, generateSlotRows, groupProblems, slotClashes, groupsUnder, majorOf, majorsOf, meetingsText, newGroupRow, newSlotRow, offeringBody, previewSlots, rowsLike, suggestedGroups,
} from './offeringFields.js';
import './offerings.css';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges.jsx';
import { initialsOf } from '../../components/layout/AppShell.jsx';

const MAJOR_OPTIONS = MAJORS.map((major) => ({ value: major, label: major }));
const SEMESTER_OPTIONS = SEMESTERS.map((n) => ({ value: String(n), label: `Semester ${n}` }));
const TYPE_OPTIONS = SLOT_TYPES.map((type) => ({ value: type, label: type }));
const DAY_OPTIONS = DAYS.map((day) => ({ value: day.key, label: day.label }));
const PERIOD_OPTIONS = PERIODS.map((period) => ({ value: String(period.number), label: `${period.startTime}–${period.endTime}` }));

// "Dr. Rania Ezzat" is a lecturer and "Eng. Ali Hesham" a teaching assistant, by GUC convention;
// any other name gets no tag rather than a guess
const roleOf = (name) => (/^dr\.?\s/i.test(name) ? 'Lecturer' : /^eng\.?\s/i.test(name) ? 'Teaching assistant' : null);
// Initials without the title: "Dr. Rania Ezzat" -> "RE"
const instructorInitials = (name) => initialsOf(name.replace(/^(dr|eng)\.?\s+/i, ''));

// Instructors: a search box with a live count, the chosen ones as removable chips, and every
// instructor as a card to tick (the whole card is the checkbox's label)
function InstructorPicker({ instructors, chosenIds, onToggle, onClear }) {
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const shown = term ? instructors.filter((instructor) => `${instructor.name} ${instructor.email}`.toLowerCase().includes(term)) : instructors;
  const chosen = instructors.filter((instructor) => chosenIds.includes(instructor._id));

  return (
    <div className="instructor-picker">
      <div className="instructor-toolbar">
        <div className="search instructor-search">
          <Icon name="search" size={16} />
          <input
            type="search"
            className="field-control"
            placeholder="Search by name or email"
            aria-label="Search instructors"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            data-testid="offering-instructor-search"
          />
        </div>
        <p className="instructor-count" aria-live="polite" data-testid="offering-instructor-count">
          <span className="tabular">{chosen.length}</span> of {instructors.length} chosen
        </p>
        {chosen.length > 0 && (
          <button type="button" className="instructor-clear" onClick={onClear} data-testid="offering-instructor-clear">
            Clear
          </button>
        )}
      </div>

      {chosen.length > 0 && (
        <ul className="instructor-chips" aria-label="Chosen instructors" data-testid="offering-instructor-chips">
          {chosen.map((instructor) => (
            <li key={instructor._id}>
              <button type="button" className="instructor-chip" onClick={() => onToggle(instructor._id)} aria-label={`Remove ${instructor.name}`}>
                <span className="instructor-chip-avatar" aria-hidden="true">
                  {instructorInitials(instructor.name)}
                </span>
                {instructor.name}
                <Icon name="close" size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="instructor-grid" role="group" aria-label="Instructors" data-testid="offering-instructors">
        {shown.length === 0 && (
          <p className="instructor-empty">
            No instructor matches "{search.trim()}".{' '}
            <button type="button" className="instructor-clear" onClick={() => setSearch('')}>
              Show everyone
            </button>
          </p>
        )}
        {shown.map((instructor) => {
          const checked = chosenIds.includes(instructor._id);
          const role = roleOf(instructor.name);
          return (
            <label className={`instructor-card ${checked ? 'is-checked' : ''}`} key={instructor._id}>
              <input
                type="checkbox"
                className="visually-hidden"
                checked={checked}
                onChange={() => onToggle(instructor._id)}
                data-testid="offering-instructor"
                data-name={instructor.name}
              />
              <span className="instructor-avatar" aria-hidden="true">
                {instructorInitials(instructor.name)}
              </span>
              <span className="instructor-text">
                <span className="instructor-name">{instructor.name}</span>
                <span className="instructor-email">{instructor.email}</span>
                {role && <span className="instructor-role">{role}</span>}
              </span>
              <span className="instructor-tick" aria-hidden="true">
                <Icon name="check" size={14} />
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

export function OfferingFormPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [query] = useQueryState();
  const { termId } = query;

  const [courses, setCourses] = useState(null);
  const [instructors, setInstructors] = useState(null);
  const [loadError, setLoadError] = useState(null);

  const [courseCode, setCourseCode] = useState('');
  const [instructorIds, setInstructorIds] = useState([]);
  const [groups, setGroups] = useState([newGroupRow()]);
  const [slots, setSlots] = useState([newSlotRow()]);
  const [generate, setGenerate] = useState({ lectureGroup: '1', count: '2', major: '' });
  // An offering for several majors shares its lectures; each tutorial and lab section is for one of them
  const majors = majorsOf(groups);
  const severalMajors = majors.length > 1;
  const generateMajor = severalMajors ? (majors.includes(generate.major) ? generate.major : majors[0]) : '';
  const [matched, setMatched] = useState(null); // the offering whose groups the rows were copied from
  const [matching, setMatching] = useState(false);
  const slotsRef = useRef(slots);
  slotsRef.current = slots;
  const matchRun = useRef(0); // only the newest lookup may fill the rows
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  // A new offering counts as started once a course or an instructor is chosen
  const leaveDialog = useUnsavedChanges(!saving && (courseCode !== '' || instructorIds.length > 0));

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.get('/courses'), api.get('/course-offerings/instructors')])
      .then(([catalogue, staff]) => {
        if (cancelled) return;
        setCourses(catalogue.courses);
        setInstructors(staff.instructors);
      })
      .catch((err) => !cancelled && setLoadError(err));
    return () => {
      cancelled = true;
    };
  }, []);

  // Arriving from a course's page ("Offer this course"), its code is in ?course= and is chosen once
  // the catalogue has loaded, with the study groups the catalogue recommends it for
  useEffect(() => {
    if (courses && query.course && !courseCode && courses.some((entry) => entry.code === query.course)) chooseCourse(query.course);
    // only when the catalogue arrives; chooseCourse reads the newest courses itself
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courses]);

  const course = courses?.find((entry) => entry.code === courseCode) ?? null;
  const chosenInstructors = (instructors ?? []).filter((instructor) => instructorIds.includes(instructor._id));
  // Every slot needs an instructor. While the offering has exactly one, rows without a choice are
  // taken to be hers or his, so the same name does not have to be picked on every row.
  const onlyInstructor = chosenInstructors.length === 1 ? chosenInstructors[0]._id : '';
  const instructorOf = (row) => row.instructorId || onlyInstructor;

  function chooseCourse(code) {
    setCourseCode(code);
    // Start from the study groups the catalogue recommends the course for
    const chosen = courses.find((entry) => entry.code === code);
    const suggested = suggestedGroups(chosen);
    if (suggested.length) setGroups(suggested);
  }

  // Once a study group (a major and semester) has an offering in the term, the next course for
  // that SAME study group starts with the same lecture groups and tutorial groups; the
  // administrator can still change them. A course for another semester has nothing to copy and
  // starts empty. Only while the slots are untouched, so nothing typed is ever replaced.
  // Runs again whenever the course, the eligible groups or the term change (see the effect below).
  async function matchStudyGroup(chosen, forGroups) {
    const run = ++matchRun.current;
    setMatched(null);
    // Rows copied for the previous choice (none has a room yet) do not belong to this one
    const untouched = slotsRef.current.every((row) => row.room.trim() === '');
    if (untouched && slotsRef.current.length > 1) {
      const fresh = [newSlotRow()];
      slotsRef.current = fresh;
      setSlots(fresh);
    }
    if (!chosen || !termId) return;
    setMatching(true);
    try {
      const { offerings } = await api.get('/course-offerings', { termId });
      const groupCount = (offering) => offering.groupCounts?.Tutorial ?? offering.groupCounts?.Lab ?? 0;
      const reference = offerings
        .filter((offering) => offering.course.code !== chosen.code)
        .filter((offering) => offering.eligibleGroups.some((group) => forGroups.some((row) => row.major === group.major && Number(row.semester) === group.semester)))
        .sort((a, b) => groupCount(b) - groupCount(a))[0];
      if (!reference || run !== matchRun.current) return;
      const { offering } = await api.get(`/course-offerings/${reference._id}`);
      const like = rowsLike(offering.slots, chosen);
      if (like.rows.length === 0 || run !== matchRun.current) return; // a newer choice took over
      if (!slotsRef.current.every((row) => row.room.trim() === '')) return; // something was typed meanwhile
      setSlots(like.rows);
      setGenerate((now) => ({ ...now, count: String(groupsUnder(like.rows, now.lectureGroup, now.major, majorsOf(forGroups))) }));
      setMatched({ code: offering.course.code, lectureGroups: like.lectureGroups, groups: like.groups });
    } catch {
      // only a convenience: without it the rows are created by hand as before
    } finally {
      if (run === matchRun.current) setMatching(false);
    }
  }

  // The study group is the course's eligible groups: copy again when they, the course or the term change
  const groupsKey = groups.map((row) => `${row.major}-${row.semester}`).join(',');
  useEffect(() => {
    if (!courses) return;
    matchStudyGroup(courses.find((entry) => entry.code === courseCode), groups);
    // groupsKey stands for groups; matchStudyGroup reads the newest state through refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseCode, groupsKey, termId, courses]);

  function toggleInstructor(id) {
    setInstructorIds((current) => (current.includes(id) ? current.filter((other) => other !== id) : [...current, id]));
    // A slot cannot keep an instructor who is no longer on the offering
    setSlots((current) => current.map((row) => (row.instructorId === id ? { ...row, instructorId: '' } : row)));
  }

  const setGroup = (key, change) => setGroups((current) => current.map((row) => (row.key === key ? { ...row, ...change } : row)));
  const setSlot = (key, change) => setSlots((current) => current.map((row) => (row.key === key ? { ...row, ...change } : row)));
  // A new row repeats the last one's type, day and capacity: groups are usually entered in runs
  const addSlot = () =>
    setSlots((current) => {
      const last = current[current.length - 1];
      return [...current, newSlotRow(last ? { type: last.type, groupNumber: String(Number(last.groupNumber) + 1), lectureGroup: last.lectureGroup, day: last.day, period: last.period, maxCapacity: last.maxCapacity } : {})];
    });

  async function handleSubmit(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const { offering, warnings } = await api.post('/course-offerings', offeringBody({ courseCode, termId, instructorIds, groups, slots: slots.map((row) => ({ ...row, instructorId: instructorOf(row) })) }));
      toast.success(`${offering.course.code} offering created as a draft`);
      navigate(`/admin/offerings/${offering._id}`, { state: { warnings, created: true } });
    } catch (err) {
      setError(err.message);
      window.scrollTo({ top: 0 });
    } finally {
      setSaving(false);
    }
  }

  const backTo = `/admin/offerings${termId ? `?termId=${termId}` : ''}`;
  const back = (
    <Link to={backTo} className="offering-back" data-testid="offering-form-back">
      <Icon name="chevronLeft" size={16} /> Course offerings
    </Link>
  );

  if (loadError) {
    return (
      <div className="page" data-testid="offering-form-page">
        {back}
        <p className="notice notice-danger" data-testid="offering-load-error">
          {loadError.message}
        </p>
      </div>
    );
  }
  if (!courses || !instructors) return <Spinner fullPage />;

  const missingInstructor = slots.filter((row) => !instructorOf(row)).length;
  const missingRoom = slots.filter((row) => !row.room.trim()).length;
  const clashes = slotClashes(slots, instructorOf);
  const groupProblem = groupProblems(groups);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  // What Create waits for, in form order; clashes are only warned about (the server decides)
  const checklist = [
    { key: 'term', done: Boolean(termId), text: 'Term' },
    { key: 'course', done: Boolean(courseCode), text: course ? course.code : 'Course' },
    { key: 'instructors', done: instructorIds.length > 0, text: instructorIds.length ? plural(instructorIds.length, 'instructor') : 'Instructors' },
    { key: 'groups', done: !groupProblem, text: 'Eligible groups' },
    {
      key: 'slots',
      done: missingRoom === 0 && missingInstructor === 0,
      text:
        missingRoom || missingInstructor
          ? [missingRoom && `${plural(missingRoom, 'slot')} without a room`, missingInstructor && `${plural(missingInstructor, 'slot')} without an instructor`]
              .filter(Boolean)
              .join(', ')
          : plural(slots.length, 'slot'),
    },
  ];
  const canSave = checklist.every((item) => item.done);

  return (
    <div className="page" data-testid="offering-form-page">
      {back}
      <header className="page-header">
        <div>
          <h1>New offering</h1>
          <p>A catalogue course given in one term, with its lecture, tutorial and lab groups. It starts as a draft.</p>
        </div>
      </header>

      <form className="panel stack offering-form" onSubmit={handleSubmit} noValidate data-testid="offering-form">
        {error && (
          <p role="alert" className="notice notice-danger" data-testid="offering-form-error">
            {error}
          </p>
        )}

        <fieldset className="offering-group">
          <legend>
            <span className="form-step">1</span> Term and course
          </legend>
          <div className="offering-grid">
            <TermPicker testId="offering-term" />
            <Field
              as="select"
              label="Course"
              hint={course ? undefined : 'From the course catalogue, grouped by department.'}
              options={[{ value: '', label: 'Choose a course…' }, ...courseOptionGroups(courses)]}
              value={courseCode}
              onChange={(event) => chooseCourse(event.target.value)}
              testId="offering-course"
            />
          </div>
          {course && (
            <dl className="offering-course-facts" data-testid="offering-course-facts">
              <div>
                <dt>Credit hours</dt>
                <dd className="tabular">{course.creditHours}</dd>
              </div>
              <div>
                <dt>Lecture / tutorial / lab hours</dt>
                <dd className="tabular">
                  {course.lectureHours} / {course.tutorialHours} / {course.labHours}
                </dd>
              </div>
              <div className="offering-course-meetings">
                <dt>Per group</dt>
                <dd>{meetingsText(course) || '—'}</dd>
              </div>
            </dl>
          )}
        </fieldset>

        <fieldset className="offering-group">
          <legend>
            <span className="form-step">2</span> Instructors
          </legend>
          <p className="field-hint">Choose at least one. Every slot is taught by one of them, and nobody can teach two slots at the same time.</p>
          {instructors.length === 0 ? (
            <p className="notice" data-testid="offering-no-instructors">
              No instructors exist yet. They are added with the instructor seed.
            </p>
          ) : (
            <InstructorPicker
              instructors={instructors}
              chosenIds={instructorIds}
              onToggle={toggleInstructor}
              onClear={() => instructorIds.forEach((instructorId) => toggleInstructor(instructorId))}
            />
          )}
        </fieldset>

        <fieldset className="offering-group">
          <legend>
            <span className="form-step">3</span> Who may take it
          </legend>
          <p className="field-hint">The majors and semester this offering is for. All groups of one offering are in the same semester.</p>
          {groupProblem && (
            <p className="field-error" role="alert" data-testid="offering-group-problem">
              {groupProblem}
            </p>
          )}
          <div className="offering-rows">
            {groups.map((row, index) => (
              <div className="offering-row offering-row-group" key={row.key} data-testid="offering-group-row">
                <Field as="select" label="Major" options={MAJOR_OPTIONS} value={row.major} onChange={(event) => setGroup(row.key, { major: event.target.value })} testId={`offering-group-major-${index}`} />
                <Field as="select" label="Semester" options={SEMESTER_OPTIONS} value={row.semester} onChange={(event) => setGroup(row.key, { semester: event.target.value })} testId={`offering-group-semester-${index}`} />
                <Button
                  variant="ghost"
                  size="sm"
                  className="btn-remove"
                  onClick={() => setGroups((current) => current.filter((other) => other.key !== row.key))}
                  disabled={groups.length === 1}
                  aria-label={`Remove ${row.major} semester ${row.semester}`}
                  testId={`offering-group-remove-${index}`}
                >
                  Remove
                </Button>
              </div>
            ))}
          </div>
          <div>
            <Button variant="secondary" size="sm" onClick={() => setGroups((current) => [...current, newGroupRow({ major: 'DMET', semester: current[0]?.semester ?? '1' })])} testId="offering-group-add">
              Add a group
            </Button>
          </div>
        </fieldset>

        <fieldset className="offering-group" data-matching={matching || undefined}>
          <legend>
            <span className="form-step">4</span> Weekly slots
          </legend>
          <p className="field-hint">
            One row per weekly meeting. A group that meets twice a week has two rows with the same group number. Tutorials and labs
            name the lecture group their students attend.
          </p>
          {matched && (
            <p className="notice" data-testid="slot-matched">
              The rows below match <span className="tabular">{matched.code}</span> in this term: {matched.lectureGroups} lecture group
              {matched.lectureGroups === 1 ? '' : 's'} and {matched.groups} tutorial group{matched.groups === 1 ? '' : 's'}. Give each its day, period
              and room; add or remove rows if this course needs a different number.
            </p>
          )}
          {/* "Lecture group 1 has 10 tutorial groups": sets the rows for that one lecture group; times and rooms are filled in below */}
          <div className="offering-generate" data-testid="slot-gen">
            <Field
              type="number"
              min="1"
              step="1"
              label="Lecture group"
              value={generate.lectureGroup}
              onChange={(event) => setGenerate((now) => ({ ...now, lectureGroup: event.target.value, count: String(groupsUnder(slots, event.target.value, generateMajor, majors) || 2) }))}
              testId="slot-gen-lecture"
            />
            {severalMajors && (
              <Field
                as="select"
                label="For"
                options={majors.map((major) => ({ value: major, label: major }))}
                value={generateMajor}
                onChange={(event) => setGenerate((now) => ({ ...now, major: event.target.value, count: String(groupsUnder(slots, now.lectureGroup, event.target.value, majors)) }))}
                testId="slot-gen-major"
              />
            )}
            <Field
              type="number"
              min="0"
              max="40"
              step="1"
              label={severalMajors ? `${generateMajor} tutorial groups it has` : 'Tutorial groups it has'}
              value={generate.count}
              onChange={(event) => setGenerate((now) => ({ ...now, count: event.target.value }))}
              testId="slot-gen-count"
            />
            <Button
              variant="secondary"
              onClick={() => setSlots((current) => generateSlotRows(current, course, Number(generate.lectureGroup), Number(generate.count), generateMajor, majors))}
              disabled={!(Number(generate.lectureGroup) >= 1) || !(Number(generate.count) >= 0) || Number(generate.count) > 40}
              testId="slot-gen-create"
            >
              Apply
            </Button>
            <p className="field-hint">
              Sets how many tutorial{course?.labHours > 0 ? ' and lab' : ''} groups this lecture group has: missing groups are added (numbered after the
              highest group so far), surplus ones are removed from the end. Other lecture groups and the rows you filled in stay as they
              are. Which students attend which group is decided later, in the schedule templates.
              {severalMajors && ` ${majors.join(' and ')} share the lectures, but each tutorial and lab section is for one of them: set the count once per major.`}
            </p>
          </div>
          <div className="offering-rows">
            {slots.map((row, index) => (
              <div className="offering-slot" key={row.key}>
                <div className={`offering-row offering-row-slot ${severalMajors ? 'has-major' : ''} ${clashes.has(row.key) ? 'has-clash' : ''}`} data-testid="offering-slot-row">
                  <Field as="select" label="Type" options={TYPE_OPTIONS} value={row.type} onChange={(event) => setSlot(row.key, { type: event.target.value })} testId={`slot-type-${index}`} />
                  <Field type="number" min="1" step="1" label="Group" value={row.groupNumber} onChange={(event) => setSlot(row.key, { groupNumber: event.target.value })} required testId={`slot-group-${index}`} />
                  <Field
                    type="number"
                    min="1"
                    step="1"
                    label="Lecture group"
                    value={row.type === 'Lecture' ? '' : row.lectureGroup}
                    onChange={(event) => setSlot(row.key, { lectureGroup: event.target.value })}
                    disabled={row.type === 'Lecture'}
                    required={row.type !== 'Lecture'}
                    testId={`slot-lectureGroup-${index}`}
                  />
                  {severalMajors && (
                    <Field
                      as="select"
                      label="For"
                      options={row.type === 'Lecture' ? [{ value: '', label: 'Both' }] : majors.map((major) => ({ value: major, label: major }))}
                      value={majorOf(row, majors)}
                      onChange={(event) => setSlot(row.key, { major: event.target.value })}
                      disabled={row.type === 'Lecture'}
                      testId={`slot-major-${index}`}
                    />
                  )}
                  <Field as="select" label="Day" options={DAY_OPTIONS} value={row.day} onChange={(event) => setSlot(row.key, { day: event.target.value })} testId={`slot-day-${index}`} />
                  <Field as="select" label="Period" options={PERIOD_OPTIONS} value={row.period} onChange={(event) => setSlot(row.key, { period: event.target.value })} testId={`slot-period-${index}`} />
                  <Field label="Room" value={row.room} onChange={(event) => setSlot(row.key, { room: event.target.value })} required testId={`slot-room-${index}`} />
                  <Field
                    as="select"
                    label="Instructor"
                    options={[{ value: '', label: 'Choose…' }, ...chosenInstructors.map((instructor) => ({ value: instructor._id, label: instructor.name }))]}
                    value={instructorOf(row)}
                    required
                    onChange={(event) => setSlot(row.key, { instructorId: event.target.value })}
                    testId={`slot-instructor-${index}`}
                  />
                  <Field type="number" min="0" step="1" label="Capacity" value={row.maxCapacity} onChange={(event) => setSlot(row.key, { maxCapacity: event.target.value })} required testId={`slot-capacity-${index}`} />
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setSlots((current) => current.filter((other) => other.key !== row.key))}
                    disabled={slots.length === 1}
                    aria-label={`Remove ${row.type} ${row.groupNumber}`}
                    className="btn-remove btn-icon"
                    title="Remove this slot"
                    testId={`slot-remove-${index}`}
                  >
                    <Icon name="trash" size={16} />
                  </Button>
                </div>
                {clashes.has(row.key) && (
                  <p className="offering-clash" data-testid={`slot-clash-${index}`}>
                    <Icon name="alert" size={14} /> {clashes.get(row.key)}
                  </p>
                )}
              </div>
            ))}
          </div>
          <div>
            <Button variant="secondary" size="sm" onClick={addSlot} testId="slot-add">
              Add a slot
            </Button>
          </div>
        </fieldset>

        <fieldset className="offering-group">
          <legend>
            <span className="form-step">5</span> The week so far
          </legend>
          <WeeklySchedule slots={previewSlots(slots, course)} testId="offering-preview" />
        </fieldset>

        {/* Always in reach at the bottom of the screen: what is still missing, and Create */}
        <div className="savebar" data-testid="offering-savebar">
          <ul className="savebar-checklist" aria-label="Before creating">
            {checklist.map((item) => (
              <li key={item.key} className={item.done ? 'is-done' : 'is-missing'} data-testid={`offering-check-${item.key}`}>
                <Icon name={item.done ? 'check' : 'alert'} size={14} />
                {item.text}
              </li>
            ))}
            {clashes.size > 0 && (
              <li className="is-warning" data-testid="offering-check-clashes">
                <Icon name="alert" size={14} />
                {plural(clashes.size, 'slot')} clash
              </li>
            )}
          </ul>
          <div className="row">
            <Button variant="ghost" onClick={() => navigate(backTo)} testId="offering-cancel">
              Cancel
            </Button>
            <Button type="submit" loading={saving} disabled={!canSave} testId="offering-save">
              {course ? `Create ${course.code} offering` : 'Create offering'}
            </Button>
          </div>
        </div>
      </form>
      {leaveDialog}
    </div>
  );
}
