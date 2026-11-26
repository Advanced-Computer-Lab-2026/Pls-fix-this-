// Req 22: create a course offering with its lecture, tutorial and lab slots. The server owns the
// rules (rooms, instructors, the course's hours). An offering only says which sections exist; which
// students attend which is decided in the schedule templates. A new offering is always a draft.
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { TermSelect, useTerms } from '../../components/schedule/TermSelect.jsx';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import {
  Button, ErrorNotice, Field, Icon, Input, Notice, Panel, PersonAvatar, Select, Skeleton, useToast,
} from '../../components/ui';
import {
  DAYS, MAJORS, PERIODS, SEMESTERS, SLOT_TYPES, generateSlotRows, groupsUnder, majorOf, majorsOf, meetingsText, newGroupRow,
  newSlotRow, offeringBody, previewSlots, rowsLike,
} from './offeringFields.js';
import './offerings.css';
// The numbered steps and orange stepper (same look as the New course form)
import { FormStep, FormStepper } from '../../components/ui/FormStepper.jsx';
// The unfinished form is kept as a draft in this browser (leaving the page doesn't lose it)
import { draftTimeText, useDraftAutosave, useFormDraft } from '../../hooks/useFormDraft.js';
// One course for several semesters at once (DMET 502 for DMET 5 and CSEN 7): one offering per semester
import { multiSemesterBody, semesterGroupsText, semestersOf, suggestedAllGroups } from './offeringFields.js';
// Which weekly meeting of its group each slot line is
import { meetingInfo } from './offeringFields.js';
// Explaining where the tutorial groups come from (another course of the same students)
import { lectureSplitOf, rangesText, renumberSections } from './offeringFields.js';

export function OfferingFormPage() {
  // One step on screen at a time, like the template wizard (the stepper and Back / Next move between them)
  const [stepIndex, setStepIndex] = useState(0);
  const navigate = useNavigate();
  const toast = useToast();
  const [query, setQuery] = useQueryState();
  const { termId } = query;
  const { data: terms } = useTerms();
  const { data: loaded, error: loadError } = useLoad(
    () =>
      Promise.all([api.get('/courses'), api.get('/course-offerings/instructors')]).then(([c, i]) => ({
        courses: c.courses,
        instructors: i.instructors,
      })),
    []
  );
  const courses = loaded?.courses;
  const instructors = loaded?.instructors;

  // Start from the draft left last time, if any. Its rows get fresh keys, so rows added later never
  // reuse one of theirs.
  const draft = useFormDraft('new-offering');
  const restored = draft.initial;
  const [courseCode, setCourseCode] = useState(restored?.courseCode ?? '');
  const [instructorIds, setInstructorIds] = useState(restored?.instructorIds ?? []);
  // No eligible group to start with, so the step only ticks once one is added (choosing a course still
  // suggests its recommended groups)
  const [groups, setGroups] = useState(() => (restored?.groups ?? []).map(({ key: _key, ...row }) => newGroupRow(row)));
  // Instructor picker: search text and filter (the list is long)
  const [instructorSearch, setInstructorSearch] = useState('');
  const [instructorFilter, setInstructorFilter] = useState('all');
  const [slots, setSlots] = useState(() =>
    // a new form starts with no lines: Quick setup (or Add a meeting) makes them
    restored?.slots?.length ? restored.slots.map(({ key: _key, ...row }) => newSlotRow(row)) : []
  );
  const [generate, setGenerate] = useState(restored?.generate ?? { lectureGroup: '1', count: '2', major: '' });
  // Groups in several semesters: the slots are edited one semester at a time (each numbers its own
  // groups from 1) and saved as one offering per semester. Everything below the semester tabs (major
  // tabs, Quick setup, copying another course's groups) works inside the open semester.
  const semesterList = semestersOf(groups);
  const severalSemesters = semesterList.length > 1;
  const [semesterChoice, setSemesterTab] = useState(restored?.semesterTab ?? '');
  const activeSemester = semesterList.includes(semesterChoice) ? semesterChoice : semesterList[0] ?? '';
  // A row's semester: its own while that is one of the groups' semesters, otherwise the first one
  const semesterOfRow = (r) => (semesterList.includes(String(r.semester)) ? String(r.semester) : semesterList[0] ?? '');
  const inSemester = (r) => !severalSemesters || semesterOfRow(r) === activeSemester;
  const semGroups = severalSemesters ? groups.filter((g) => String(g.semester) === activeSemester) : groups;
  const semRows = slots.filter(inSemester);
  // Change only the open semester's rows (they keep its semester); other semesters stay as they are
  const setSemRows = (update) =>
    setSlots((all) => {
      const next = update(all.filter(inSemester)).map((r) => (activeSemester ? { ...r, semester: activeSemester } : r));
      return [...all.filter((r) => !inSemester(r)), ...next];
    });
  const majors = majorsOf(semGroups);
  const severalMajors = majors.length > 1;
  // With several majors the slots are edited in tabs: the shared lectures, then each major's
  // tutorials and labs ('lectures' or a major). Quick setup works for the major whose tab is open.
  const [slotTabChoice, setSlotTab] = useState(restored?.slotTab ?? '');
  const slotTab = slotTabChoice === 'lectures' || majors.includes(slotTabChoice) ? slotTabChoice : majors[0] ?? 'lectures';
  const generateMajor = severalMajors ? (majors.includes(slotTab) ? slotTab : majors.includes(generate.major) ? generate.major : majors[0]) : '';
  const [matched, setMatched] = useState(null);
  // Another course the same students already have this term, and how its groups are split between
  // lectures ({ code, name, split, copied }): explains where the number of tutorial groups comes from
  const [reference, setReference] = useState(null);

  // The draft: kept while the form is being filled in (not while it's still untouched), with the
  // term too; coming back without a term in the address takes the draft's term again
  const [showRestored, setShowRestored] = useState(Boolean(restored));
  const pristine = !courseCode && !instructorIds.length && !groups.length && !slots.length;
  useDraftAutosave(
    draft,
    { termId, courseCode, instructorIds, groups, slots, generate, slotTab: slotTabChoice, semesterTab: semesterChoice },
    { skip: pristine }
  );
  useEffect(() => {
    if (restored?.termId && !termId) setQuery({ termId: restored.termId }, { replace: true });
    // only when the page opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const discardDraft = () => {
    draft.clear();
    setCourseCode('');
    setInstructorIds([]);
    setGroups([]);
    setSlots([]);
    setGenerate({ lectureGroup: '1', count: '2', major: '' });
    setSlotTab('');
    setSemesterTab('');
    setMatched(null);
    setReference(null);
    setShowRestored(false);
  };
  // The open semester's rows and how to change them, for the study-group match (it finishes later)
  const slotsRef = useRef(semRows);
  slotsRef.current = semRows;
  const setSemRowsRef = useRef(setSemRows);
  setSemRowsRef.current = setSemRows;
  const matchRun = useRef(0);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const course = courses?.find((c) => c.code === courseCode) ?? null;
  const chosenInstructors = (instructors ?? []).filter((i) => instructorIds.includes(i._id));
  // With exactly one instructor, rows without a choice are taken to be theirs
  const onlyInstructor = chosenInstructors.length === 1 ? chosenInstructors[0]._id : '';
  const instructorOf = (row) => row.instructorId || onlyInstructor;

  function chooseCourse(code) {
    setCourseCode(code);
    // all the semesters it's recommended for (DMET 502: DMET 5 and CSEN 7)
    const suggested = suggestedAllGroups(courses.find((c) => c.code === code));
    if (suggested.length) setGroups(suggested);
  }

  // A study group that already has an offering this term: the next course for it starts with the
  // same lecture and tutorial groups. Only while the slots are untouched, so nothing typed is lost.
  async function matchStudyGroup(chosen, forGroups) {
    const run = ++matchRun.current;
    setMatched(null);
    setReference(null);
    const untouched = slotsRef.current.every((r) => r.room.trim() === '');
    if (untouched && slotsRef.current.length > 0) {
      const fresh = [];
      slotsRef.current = fresh;
      setSemRowsRef.current(() => fresh);
    }
    if (!chosen || !termId) return;
    try {
      const { offerings } = await api.get('/course-offerings', { termId });
      const groupCount = (o) => o.groupCounts?.Tutorial ?? o.groupCounts?.Lab ?? 0;
      // a core course first (every student of the study group takes it; an elective may have fewer groups)
      const isCore = (o) => (courses?.find((c) => c.code === o.course.code)?.courseType === 'elective' ? 0 : 1);
      const reference = offerings
        .filter((o) => o.course.code !== chosen.code)
        .filter((o) => o.eligibleGroups.some((g) => forGroups.some((r) => r.major === g.major && Number(r.semester) === g.semester)))
        .sort((a, b) => isCore(b) - isCore(a) || groupCount(b) - groupCount(a))[0];
      if (!reference || run !== matchRun.current) return;
      const { offering } = await api.get(`/course-offerings/${reference._id}`);
      // Shown whether or not its groups are copied, so it's clear where the number comes from
      const split = lectureSplitOf(offering.slots, majorsOf(forGroups));
      if (run !== matchRun.current) return;
      if (split.length) setReference({ code: offering.course.code, name: offering.course.name, split, copied: false });
      const like = rowsLike(offering.slots, chosen);
      if (!like.rows.length || run !== matchRun.current) return;
      if (!slotsRef.current.every((r) => r.room.trim() === '')) return;
      setSemRowsRef.current(() => like.rows);
      setGenerate((g) => ({ ...g, count: String(groupsUnder(like.rows, g.lectureGroup, g.major, majorsOf(forGroups))) }));
      setMatched({ code: offering.course.code, lectureGroups: like.lectureGroups, groups: like.groups });
      setReference((r) => (r ? { ...r, copied: true } : r));
    } catch {
      // Only a convenience: without it the rows are made by hand
    }
  }

  const groupsKey = groups.map((r) => `${r.major}-${r.semester}`).join(',');
  useEffect(() => {
    if (!courses) return;
    // the open semester's groups (with one semester, all of them)
    matchStudyGroup(courses.find((c) => c.code === courseCode), semGroups);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseCode, groupsKey, termId, courses, activeSemester]);

  function toggleInstructor(id) {
    setInstructorIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
    setSlots((rows) => rows.map((r) => (r.instructorId === id ? { ...r, instructorId: '' } : r)));
  }
  const setGroup = (key, change) => setGroups((rows) => rows.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const setSlot = (key, change) => setSlots((rows) => rows.map((r) => (r.key === key ? { ...r, ...change } : r)));
  // A new row repeats the last one: groups are usually entered in runs
  const addSlot = () =>
    setSemRows((rows) => {
      const last = rows[rows.length - 1];
      return [
        ...rows,
        newSlotRow(last ? { type: last.type, groupNumber: String(Number(last.groupNumber) + 1), lectureGroup: last.lectureGroup, day: last.day, period: last.period, maxCapacity: last.maxCapacity } : {}),
      ];
    });

  async function submit(event) {
    event.preventDefault();
    // Enter before the last step goes to the next one (when this one is filled in)
    if (stepIndex < steps.length - 1) {
      if (steps[stepIndex].done) setStepIndex(stepIndex + 1);
      return;
    }
    setSaving(true);
    setError('');
    try {
      // Several semesters: one offering per semester, saved together; opens the first one
      if (severalSemesters) {
        const withInstructors = slots.map((r) => ({ ...r, instructorId: instructorOf(r) }));
        const { offerings, warnings } = await api.post(
          '/course-offerings/multi-semester',
          multiSemesterBody({ courseCode, termId, instructorIds, groups, slots: withInstructors, semesterOfRow })
        );
        draft.clear();
        toast.success(`${courseCode} created for ${offerings.length} semesters, one draft offering each`);
        navigate(`/admin/offerings/${offerings[0]._id}`, { state: { warnings }, replace: true });
        return;
      }
      const { offering, warnings } = await api.post(
        '/course-offerings',
        offeringBody({ courseCode, termId, instructorIds, groups, slots: slots.map((r) => ({ ...r, instructorId: instructorOf(r) })) })
      );
      draft.clear(); // created: the draft isn't needed any more
      toast.success(`${offering.course.code} offering created as a draft`);
      navigate(`/admin/offerings/${offering._id}`, { state: { warnings }, replace: true });
    } catch (e) {
      setError(e);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  }

  const back = { to: `/admin/offerings${termId ? `?termId=${termId}` : ''}`, label: 'Course offerings' };
  if (loadError) {
    return (
      <>
        <PageHeader title="New offering" back={back} />
        <Notice tone="danger">{loadError.message}</Notice>
      </>
    );
  }

  const missingInstructor = slots.some((r) => !instructorOf(r));
  // a line with no day or period yet (they start empty)
  const missingTime = slots.some((r) => !r.day || !r.period);
  // A line is filled in once it has a day, a period, a room and an instructor
  const rowDone = (r) => Boolean(r.day && r.period && r.room.trim() && instructorOf(r));
  const slotsMissing = slots.filter((r) => !rowDone(r)).length;

  // Slot tabs (several majors only): the shared lectures, then each major's tutorials and labs
  const inTab = (tab) => (r) =>
    tab === 'lectures' ? r.type === 'Lecture' : r.type !== 'Lecture' && majorOf(r, majors) === tab;
  const slotTabs = severalMajors
    ? [
        { id: 'lectures', label: 'Lectures', note: 'shared' },
        ...majors.map((m) => ({ id: m, label: `${m} sections`, note: 'tutorials and labs' })),
      ].map((tab) => ({ ...tab, rows: semRows.filter(inTab(tab.id)) }))
    : [];
  // only the open semester's rows (with one semester, all of them)
  const shownSlots = severalMajors ? semRows.filter(inTab(slotTab)) : semRows;
  // "meeting 1 of 2" for each shown line, and where each group starts
  const meetings = meetingInfo(shownSlots);

  // The explanation of the tutorial groups: the other course's split, and whether the lines still match it
  const studyGroupText = semGroups.length ? `${majorsOf(semGroups).join(' + ')} semester ${semGroups[0].semester}` : 'these students';
  const referenceTotal = reference ? reference.split.reduce((n, part) => n + part.groups.length, 0) : 0;
  const currentSplit = lectureSplitOf(semRows.map((r) => ({ ...r, major: r.type === 'Lecture' ? '' : majorOf(r, majors) })));
  const referenceDiffers = Boolean(reference) && JSON.stringify(currentSplit) !== JSON.stringify(reference.split);
  // Semester tabs (groups in several semesters only): each with its rows
  const semesterTabs = severalSemesters
    ? semesterList.map((semester) => ({ semester, label: semesterGroupsText(groups, semester), rows: slots.filter((r) => semesterOfRow(r) === semester) }))
    : [];
  // The types a line can have in the open tab
  const typesHere = !severalMajors ? SLOT_TYPES : slotTab === 'lectures' ? ['Lecture'] : SLOT_TYPES.filter((t) => t !== 'Lecture');
  // Add a meeting in the open tab: it repeats the tab's last line, or starts one of the tab's kind
  const addSlotHere = () => {
    if (!severalMajors) return addSlot();
    return setSemRows((rows) => {
      const last = [...rows].reverse().find(inTab(slotTab));
      const base = last
        ? { type: last.type, groupNumber: String(Number(last.groupNumber) + 1), lectureGroup: last.lectureGroup, day: last.day, period: last.period, maxCapacity: last.maxCapacity }
        : slotTab === 'lectures'
          ? { type: 'Lecture', maxCapacity: '200' }
          : { type: 'Tutorial', lectureGroup: '1' };
      // a new group of one major goes after that major's groups; the next majors' groups move up
      return renumberSections([...rows, newSlotRow({ ...base, ...(slotTab === 'lectures' ? {} : { major: slotTab }) })], majors);
    });
  };
  // at least one meeting, and with several semesters, meetings in each of them
  const missingMeetings = !slots.length || semesterList.some((s) => !slots.some((r) => semesterOfRow(r) === s));
  const canSave =
    Boolean(courseCode && termId && instructorIds.length && groups.length) && !missingMeetings && !missingInstructor && !missingTime;

  // What Quick setup's button would do to the open semester's lines, so it says so before it's clicked
  const quick = (() => {
    const lectureGroup = Number(generate.lectureGroup);
    const count = Number(generate.count);
    if (!(lectureGroup >= 1) || !(count >= 0) || count > 40 || generate.count === '') return { label: 'Create rows', disabled: true };
    const hasLecture = semRows.some((r) => r.type === 'Lecture' && Number(r.groupNumber) === lectureGroup);
    const lectureOnly = course && !course.tutorialHours && !course.labHours;
    const plural = (n) => `${n} group${n === 1 ? '' : 's'}`;
    if (lectureOnly) {
      return hasLecture ? { label: `Lecture ${lectureGroup} is there`, disabled: true } : { label: `Create lecture ${lectureGroup}` };
    }
    const existing = groupsUnder(semRows, lectureGroup, generateMajor, majors);
    const groupChange = count > existing ? `add ${plural(count - existing)}` : count < existing ? `remove ${plural(existing - count)}` : '';
    if (!hasLecture) return { label: `Create lecture ${lectureGroup}${groupChange ? ` + ${groupChange.replace(/^add /, '')}` : ''}` };
    if (groupChange) return { label: groupChange[0].toUpperCase() + groupChange.slice(1) };
    return { label: `Already ${plural(count)}`, disabled: true };
  })();

  // The instructor picker: the search (name or email) and the filter (lecturers are "Dr.", teaching
  // assistants "Eng.")
  const search = instructorSearch.trim().toLowerCase();
  const INSTRUCTOR_FILTERS = {
    all: () => true,
    lecturers: (i) => /^dr\.?\s/i.test(i.name),
    tas: (i) => /^eng\.?\s/i.test(i.name),
  };
  // The picker's cards: every instructor matching the search and the filter, chosen ones included
  const shownInstructors = (instructors ?? []).filter(
    (i) => INSTRUCTOR_FILTERS[instructorFilter](i) && (!search || `${i.name} ${i.email ?? ''}`.toLowerCase().includes(search))
  );
  const filterCounts = Object.fromEntries(
    Object.entries(INSTRUCTOR_FILTERS).map(([key, test]) => [key, (instructors ?? []).filter(test).length])
  );
  const roleOf = (i) => (INSTRUCTOR_FILTERS.lecturers(i) ? { id: 'lecturer', label: 'Lecturer' } : INSTRUCTOR_FILTERS.tas(i) ? { id: 'ta', label: 'TA' } : null);

  // The four steps and when each is filled in (only a guide: the server still checks everything)
  const steps = [
    { id: 'course', title: 'Course and term', done: Boolean(courseCode && termId) },
    { id: 'instructors', title: 'Instructors', done: instructorIds.length > 0 },
    // several semesters are fine now: one offering per semester
    { id: 'groups', title: 'Eligible groups', done: groups.length > 0 },
    {
      id: 'slots',
      title: 'Slots',
      // and, with several semesters, every semester has meetings
      done:
        slots.length > 0 &&
        slots.every(rowDone) &&
        semesterList.every((s) => slots.some((r) => semesterOfRow(r) === s)),
    },
  ];
  const shown = steps[stepIndex].id;
  const lastStep = stepIndex === steps.length - 1;
  const goTo = (index) => {
    setStepIndex(index);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  // The offering as it will be created, for the summary next to the save button
  const termName = terms?.find((t) => t._id === termId)?.name;
  const summary = [
    courseCode || 'No course yet',
    termName || 'no term yet',
    instructorIds.length ? `${instructorIds.length} instructor${instructorIds.length === 1 ? '' : 's'}` : 'no instructor yet',
    groups.map((g) => `${g.major} sem ${g.semester}`).join(', ') || 'no group yet',
    `${slots.length} slot${slots.length === 1 ? '' : 's'}`,
    ...(severalSemesters ? [`${semesterList.length} offerings, one per semester`] : []),
  ];

  return (
    <>
      <PageHeader title="New offering" subtitle="A catalogue course given in one term. It starts as a draft." back={back} />
      {/* The unfinished form from last time was restored */}
      {showRestored && (
        <div className="draft-restored" role="status">
          <span>
            <strong>Draft restored</strong> from {draftTimeText(draft.restoredAt)}. Carry on where you left off.
          </span>
          <Button size="sm" variant="secondary" onClick={discardDraft}>
            Discard draft
          </Button>
        </div>
      )}
      <FormStepper steps={steps} idPrefix="offering-step" label="Offering form steps" current={stepIndex} onSelect={goTo} />
      <form onSubmit={submit} noValidate>
        <Panel padded={false}>
          {error && (
            <div className="form-errors">
              <ErrorNotice error={error} title="The offering couldn’t be created" />
            </div>
          )}

          {shown === 'course' && (
          <FormStep
            id="offering-step-course"
            number={1}
            title="Course and term"
            hint={meetingsText(course) || 'Which course, in which term.'}
          >
            <div className="form-fields">
              {!courses ? (
                <Skeleton width="100%" height="2.5rem" />
              ) : (
                <Field label="Course">
                  <Select value={courseCode} onChange={(e) => chooseCourse(e.target.value)}>
                    <option value="">Choose a course…</option>
                    {courses.map((c) => (
                      <option key={c._id} value={c.code}>
                        {c.code} {c.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              <TermSelect terms={terms} />
            </div>
          </FormStep>
          )}

          {shown === 'instructors' && (
          <FormStep
            id="offering-step-instructors"
            number={2}
            title="Instructors"
            hint="At least one. Nobody can teach two slots at the same time."
          >
            <div className="stack-sm">
              {!instructors ? (
                <Skeleton width="100%" height="12rem" />
              ) : instructors.length === 0 ? (
                <Notice>No instructors exist yet.</Notice>
              ) : (
                <div className="instructor-picker">
                  {/* Search, and who to show: everyone, lecturers (Dr.) or teaching assistants (Eng.) */}
                  <div className="instructor-picker-tools">
                    <label className="instructor-picker-search">
                      <Icon name="search" size={16} className="instructor-picker-search-icon" />
                      <input
                        type="search"
                        className="input"
                        aria-label="Search instructors"
                        value={instructorSearch}
                        onChange={(e) => setInstructorSearch(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
                        placeholder="Search by name or email"
                      />
                    </label>
                    <div className="instructor-picker-filter" role="group" aria-label="Show">
                      {[
                        ['all', 'All'],
                        ['lecturers', 'Lecturers'],
                        ['tas', 'TAs'],
                      ].map(([value, text]) => (
                        <button
                          key={value}
                          type="button"
                          className={instructorFilter === value ? 'is-on' : undefined}
                          aria-pressed={instructorFilter === value}
                          onClick={() => setInstructorFilter(value)}
                        >
                          {text}
                          <span className="tabular">{filterCounts[value]}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* The chosen ones, whatever the search or filter; × removes one */}
                  <div className="instructor-picker-chosen" aria-live="polite">
                    <span className="instructor-picker-chosen-label">
                      {chosenInstructors.length ? `${chosenInstructors.length} chosen` : 'None chosen yet'}
                    </span>
                    {chosenInstructors.map((i) => (
                      <button key={i._id} type="button" className="instructor-chip" onClick={() => toggleInstructor(i._id)} aria-label={`Remove ${i.name}`}>
                        {i.name}
                        <Icon name="close" size={12} strokeWidth={2.5} />
                      </button>
                    ))}
                  </div>

                  {/* Every instructor as a card: click to choose, click again to remove */}
                  {shownInstructors.length === 0 ? (
                    <p className="instructor-picker-empty text-callout text-secondary">No instructor matches “{instructorSearch.trim()}”.</p>
                  ) : (
                    <div className="instructor-grid" role="group" aria-label="Instructors">
                      {shownInstructors.map((i) => {
                        const on = instructorIds.includes(i._id);
                        const role = roleOf(i);
                        return (
                          <button
                            key={i._id}
                            type="button"
                            className={`instructor-card${on ? ' is-on' : ''}${role ? ` is-${role.id}` : ''}`}
                            aria-pressed={on}
                            onClick={() => toggleInstructor(i._id)}
                          >
                            <PersonAvatar name={i.name} />
                            <span className="instructor-card-text">
                              <span className="instructor-card-name" title={i.name}>{i.name}</span>
                              <span className="instructor-card-meta">
                                {role && <span className={`instructor-card-role is-${role.id}`}>{role.label}</span>}
                                {i.email && <span className="instructor-card-email" title={i.email}>{i.email}</span>}
                              </span>
                            </span>
                            <span className="instructor-card-check" aria-hidden="true">
                              {on && <Icon name="check" size={13} strokeWidth={2.75} />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </FormStep>
          )}

          {shown === 'groups' && (
          <FormStep
            id="offering-step-groups"
            number={3}
            title="Eligible groups"
            hint="Who may take it. Groups in different semesters become one offering per semester."
          >
            <div className="stack-sm">
              {groups.length === 0 && (
                <p className="text-footnote text-secondary">No group yet. Add who may take it (choosing a course suggests its groups).</p>
              )}
              {groups.map((row) => (
                <div key={row.key} className="offering-group-row">
                  <Select aria-label="Major" value={row.major} onChange={(e) => setGroup(row.key, { major: e.target.value })}>
                    {MAJORS.map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </Select>
                  <Select aria-label="Semester" value={row.semester} onChange={(e) => setGroup(row.key, { semester: e.target.value })}>
                    {SEMESTERS.map((n) => (
                      <option key={n} value={n}>
                        Semester {n}
                      </option>
                    ))}
                  </Select>
                  <Button
                    variant="plain"
                    iconOnly
                    icon="close"
                    label={`Remove ${row.major} semester ${row.semester}`}
                    onClick={() => setGroups((rows) => rows.filter((r) => r.key !== row.key))}
                    disabled={groups.length === 1}
                  />
                </div>
              ))}
              <div>
                <Button
                  size="sm"
                  icon="plus"
                  onClick={() => setGroups((rows) => [...rows, newGroupRow(rows.length ? { major: 'DMET', semester: rows[0].semester } : {})])}
                >
                  Add a group
                </Button>
              </div>
              {severalSemesters && (
                // Like DMET 502 at GUC: one course, but each semester has its own groups (5DMET1, 7MET1)
                <Notice tone="info" title={`${semesterList.length} semesters: ${semesterList.length} offerings`}>
                  {semesterList.map((s) => semesterGroupsText(groups, s)).join(' and ')} each get their own offering of{' '}
                  {courseCode || 'the course'}, created together. Each semester numbers its own groups from 1; the slots below have a tab per
                  semester.
                </Notice>
              )}
            </div>
          </FormStep>
          )}

          {shown === 'slots' && (
          <FormStep
            id="offering-step-slots"
            number={4}
            title="Slots"
            hint="One line per weekly meeting of each group."
          >
            <div className="slots-editor">
              {reference && (
                // Why this many tutorial groups: the same students already have another course this term, and
                // its groups are the starting point here (not a rule: the server doesn't enforce it)
                <Notice
                  tone={referenceDiffers ? 'warning' : 'info'}
                  title={`Why ${referenceTotal} tutorial group${referenceTotal === 1 ? '' : 's'}? ${studyGroupText} already has them in ${reference.code}`}
                >
                  <p>
                    {reference.code} {reference.name} is already given to {studyGroupText} this term, with these groups:
                  </p>
                  <ul className="reference-split">
                    {reference.split.map(({ lecture, groups: numbers }) => (
                      <li key={lecture}>
                        <strong>Lecture {lecture}</strong>: tutorial/lab group{numbers.length === 1 ? '' : 's'} {rangesText(numbers)}
                      </li>
                    ))}
                  </ul>
                  <p>
                    At GUC a tutorial group is the same students in every course, so {courseCode || 'this course'} should use the same groups
                    {reference.copied ? ', and they were copied here for you' : ''}. It&apos;s a starting point, not a rule: you can still
                    change the numbers.
                  </p>
                  {referenceDiffers && (
                    <p>
                      <strong>Your lines now differ from {reference.code}:</strong>{' '}
                      {currentSplit.length
                        ? currentSplit.map(({ lecture, groups: numbers }) => `lecture ${lecture} has groups ${rangesText(numbers)}`).join('; ')
                        : 'no tutorial or lab groups yet'}
                      .
                    </p>
                  )}
                </Notice>
              )}

              {/* How it works, in three short steps */}
              <ol className="slots-howto">
                <li>
                  <strong>Create the groups</strong> with Quick setup (or add meetings one by one).
                </li>
                <li>
                  <strong>Fill in each meeting:</strong> day, period, room and instructor.
                </li>
                <li>
                  <strong>Check the week</strong> below for overlaps.
                </li>
              </ol>

              {/* Several semesters: one tab per semester (each its own offering, numbering its own groups);
                  everything below works on the open semester. A check once a semester is filled in. */}
              {severalSemesters && (
                <div className="slots-tabs slots-semester-tabs" role="tablist" aria-label="Slots by semester">
                  {semesterTabs.map((tab) => {
                    const complete = tab.rows.length > 0 && tab.rows.every(rowDone);
                    return (
                      <button
                        key={tab.semester}
                        type="button"
                        role="tab"
                        aria-selected={activeSemester === tab.semester}
                        className={`slots-tab${activeSemester === tab.semester ? ' is-active' : ''}${complete ? ' is-done' : ''}`}
                        onClick={() => setSemesterTab(tab.semester)}
                      >
                        <span className="slots-tab-label">
                          {complete && <Icon name="check" size={14} />}
                          Semester {tab.semester}
                          <span className="slots-tab-count tabular">{tab.rows.length}</span>
                        </span>
                        <span className="slots-tab-note">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Several majors: one tab for the shared lectures and one per major's tutorials and labs, so
                  one major's sections can be finished before the next; a check once a tab is filled in */}
              {severalMajors && (
                <div className="slots-tabs" role="tablist" aria-label="Slots by major">
                  {slotTabs.map((tab) => {
                    const complete = tab.rows.length > 0 && tab.rows.every(rowDone);
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={slotTab === tab.id}
                        className={`slots-tab${slotTab === tab.id ? ' is-active' : ''}${complete ? ' is-done' : ''}`}
                        onClick={() => setSlotTab(tab.id)}
                      >
                        <span className="slots-tab-label">
                          {complete && <Icon name="check" size={14} />}
                          {tab.label}
                          <span className="slots-tab-count tabular">{tab.rows.length}</span>
                        </span>
                        <span className="slots-tab-note">{tab.note}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {severalMajors && slotTab === 'lectures' ? (
                <p className="text-footnote text-secondary">
                  Lectures are shared by {majors.join(' and ')}. Quick setup in a major&apos;s tab creates them too; here you give each lecture its
                  day, period, room and instructor.
                </p>
              ) : (
              /* Quick setup: "Lecture group 1 has 10 tutorial groups" makes the rows for that lecture group */
              <div className="slots-quick">
                <div className="slots-quick-head">
                  <Icon name="plus" size={16} />
                  <span className="slots-quick-title">Quick setup</span>
                </div>
                <div className="slots-quick-sentence">
                  <span>Lecture group</span>
                  <Input
                    aria-label="Lecture group"
                    type="number"
                    min="1"
                    inputMode="numeric"
                    value={generate.lectureGroup}
                    onChange={(e) => setGenerate((g) => ({ ...g, lectureGroup: e.target.value, count: String(groupsUnder(semRows, e.target.value, generateMajor, majors) || 2) }))}
                  />
                  <span>has</span>
                  <Input
                    aria-label="Tutorial groups it has"
                    type="number"
                    min="0"
                    max="40"
                    inputMode="numeric"
                    value={generate.count}
                    onChange={(e) => setGenerate((g) => ({ ...g, count: e.target.value }))}
                  />
                  <span>tutorial groups</span>
                  {/* with several majors: for the major whose tab is open */}
                  {severalMajors && (
                    <span>
                      for <strong>{generateMajor}</strong>
                    </span>
                  )}
                  <Button
                    size="sm"
                    onClick={() => setSemRows((rows) => renumberSections(generateSlotRows(rows, course, Number(generate.lectureGroup), Number(generate.count), generateMajor, majors), majors))}
                    disabled={quick.disabled}
                  >
                    {/* says what it will do: create, add, remove, or nothing to change */}
                    {quick.label}
                  </Button>
                </div>
                <p className="text-footnote text-secondary">
                  Fill in the sentence and click the button to get a line for every class of that lecture group. Have more lecture
                  groups? Change the first number and click again. To add or remove tutorial groups later, change the second number.
                </p>
              </div>
              )}

              {/* The meetings: one table, the column names once, one line per weekly meeting (with several
                  majors, only the open tab's lines) */}
              <div className="slots-table" role="table" aria-label="Weekly meetings">
                {shownSlots.length > 0 && (
                <div className="slots-head" role="row">
                  <span role="columnheader">Type</span>
                  <span role="columnheader">Group</span>
                  <span role="columnheader" title="The lecture group a tutorial or lab's students attend">Under lecture</span>
                  <span role="columnheader">Day</span>
                  <span role="columnheader">Period</span>
                  <span role="columnheader">Room</span>
                  <span role="columnheader">Instructor</span>
                  <span role="columnheader" title="The most students this meeting can take">Capacity</span>
                  <span role="columnheader" className="visually-hidden">Remove</span>
                </div>
                )}
                {shownSlots.length === 0 && (
                  <p className="slots-empty text-footnote text-secondary">
                    {!severalMajors
                      ? `No meetings yet${severalSemesters ? ` for semester ${activeSemester}` : ''}. Start with Quick setup above: say how many tutorial groups each lecture group has (or Add a meeting by hand).`
                      : slotTab === 'lectures'
                        ? 'No lecture yet. Use Quick setup in a major’s tab, or Add a meeting.'
                        : `No ${slotTab} tutorial or lab yet. Use Quick setup above, or Add a meeting.`}
                  </p>
                )}
                {shownSlots.map((row) => {
                  const incomplete = !rowDone(row);
                  const label = `${row.type} ${row.groupNumber}`;
                  // which weekly meeting of its group this line is (a group meeting twice has two lines)
                  const meeting = meetings.get(row.key);
                  return (
                    <div
                      key={row.key}
                      role="row"
                      className={`slots-line is-${row.type.toLowerCase()}${incomplete ? ' is-incomplete' : ''}${meeting?.startsGroup ? ' is-group-start' : ''}`}
                    >
                      <div className="slots-type-cell">
                        <Select
                          aria-label={`${label}: type`}
                          value={row.type}
                          onChange={(e) => setSlot(row.key, { type: e.target.value })}
                          disabled={typesHere.length === 1}
                        >
                          {typesHere.map((t) => (
                            <option key={t}>{t}</option>
                          ))}
                        </Select>
                        {meeting?.of > 1 && (
                          <span
                            className="slots-meeting tabular"
                            title={`Meeting ${meeting.number} of ${meeting.of}: ${label} meets ${meeting.of} times a week, one line per meeting`}
                            aria-label={`meeting ${meeting.number} of ${meeting.of}`}
                          >
                            {meeting.number} of {meeting.of}
                          </span>
                        )}
                      </div>
                      <Input
                        aria-label={`${label}: group number`}
                        type="number"
                        min="1"
                        inputMode="numeric"
                        value={row.groupNumber}
                        onChange={(e) => setSlot(row.key, { groupNumber: e.target.value })}
                      />
                      {row.type === 'Lecture' ? (
                        <span className="slots-none" aria-label={`${label}: no lecture group (it is a lecture)`}>
                          —
                        </span>
                      ) : (
                        <Input
                          aria-label={`${label}: under lecture group`}
                          type="number"
                          min="1"
                          inputMode="numeric"
                          value={row.lectureGroup}
                          onChange={(e) => setSlot(row.key, { lectureGroup: e.target.value })}
                        />
                      )}
                      <Select
                        aria-label={`${label}: day`}
                        value={row.day}
                        onChange={(e) => setSlot(row.key, { day: e.target.value })}
                        aria-invalid={!row.day ? true : undefined}
                      >
                        <option value="" disabled>
                          Day…
                        </option>
                        {DAYS.map((d) => (
                          <option key={d.key} value={d.key}>
                            {d.label}
                          </option>
                        ))}
                      </Select>
                      <Select
                        aria-label={`${label}: period`}
                        value={row.period}
                        onChange={(e) => setSlot(row.key, { period: e.target.value })}
                        aria-invalid={!row.period ? true : undefined}
                      >
                        <option value="" disabled>
                          Period…
                        </option>
                        {PERIODS.map((p) => (
                          <option key={p.number} value={p.number}>
                            {p.startTime}–{p.endTime}
                          </option>
                        ))}
                      </Select>
                      <Input
                        aria-label={`${label}: room`}
                        value={row.room}
                        onChange={(e) => setSlot(row.key, { room: e.target.value })}
                        placeholder="Room, e.g. C7.203"
                        aria-invalid={!row.room.trim() ? true : undefined}
                      />
                      <Select
                        aria-label={`${label}: instructor`}
                        value={instructorOf(row)}
                        onChange={(e) => setSlot(row.key, { instructorId: e.target.value })}
                        aria-invalid={!instructorOf(row) ? true : undefined}
                      >
                        {/* Only the instructors assigned to this offering (step 2) */}
                        <option value="">{chosenInstructors.length ? 'Choose…' : 'Assign instructors in step 2 first'}</option>
                        {chosenInstructors.map((i) => (
                          <option key={i._id} value={i._id}>
                            {i.name}
                          </option>
                        ))}
                      </Select>
                      <Input
                        aria-label={`${label}: capacity`}
                        type="number"
                        min="0"
                        inputMode="numeric"
                        value={row.maxCapacity}
                        onChange={(e) => setSlot(row.key, { maxCapacity: e.target.value })}
                      />
                      <Button
                        variant="plain"
                        iconOnly
                        icon="trash"
                        label={`Remove ${label}`}
                        onClick={() => setSemRows((rows) => renumberSections(rows.filter((r) => r.key !== row.key), majors))}
                      />
                    </div>
                  );
                })}
              </div>

              <div className="slots-footer">
                <Button size="sm" icon="plus" onClick={addSlotHere}>
                  Add a meeting
                </Button>
                <span className="text-footnote text-secondary" aria-live="polite">
                  {slots.length} meeting{slots.length === 1 ? '' : 's'}
                  {slotsMissing > 0 ? ` · ${slotsMissing} still need${slotsMissing === 1 ? 's' : ''} a day, period, room or instructor` : ' · all filled in'}
                </span>
              </div>
            </div>
          </FormStep>
          )}

          {/* A preview, not a step: no number */}
          {shown === 'slots' && (
          <FormStep
            id="offering-step-week"
            title="Week so far"
            hint={severalSemesters ? `Semester ${activeSemester}'s rows with a room, on the timetable.` : 'Rows with a room, on the timetable.'}
          >
            {/* the open semester only: different semesters are different students */}
            <WeeklySchedule slots={previewSlots(semRows, course)} emptyText="Give a slot a room to see it here." />
          </FormStep>
          )}

          <div className="form-actions">
            {/* The offering as it will be created */}
            {draft.savedAt && !pristine && (
              <span className="draft-saved text-footnote" aria-live="polite">
                <Icon name="check" size={13} /> Draft saved {draftTimeText(draft.savedAt)}
              </span>
            )}
            <p className="offering-summary text-footnote" aria-live="polite">
              {summary.map((part, i) => (
                <span key={i} className={i === 0 ? 'offering-summary-code tabular' : undefined}>
                  {part}
                </span>
              ))}
            </p>
            {lastStep && !canSave && (
              <span className="form-actions-note text-footnote text-secondary">
                {!(courseCode && termId && instructorIds.length && groups.length)
                  ? 'Choose a course, a term, an instructor and an eligible group.'
                  : missingMeetings
                    ? severalSemesters
                      ? 'Add meetings for every semester.'
                      : 'Add at least one meeting.'
                    : missingTime && missingInstructor
                    ? 'Give every slot a day, a period and an instructor.'
                    : missingTime
                      ? 'Give every slot a day and a period.'
                      : 'Give every slot an instructor.'}
              </span>
            )}
            <Button variant="secondary" onClick={() => navigate(back.to)}>
              Cancel
            </Button>
            {stepIndex > 0 && (
              <Button variant="secondary" icon="chevron-left" onClick={() => goTo(stepIndex - 1)}>
                Back
              </Button>
            )}
            {lastStep ? (
              <Button type="submit" variant="success" loading={saving} disabled={!canSave}>
                Create offering
              </Button>
            ) : (
              <Button variant="primary" onClick={() => goTo(stepIndex + 1)} disabled={!steps[stepIndex].done} data-testid="offering-next">
                Next: {steps[stepIndex + 1].title}
              </Button>
            )}
          </div>
        </Panel>
      </form>
    </>
  );
}
