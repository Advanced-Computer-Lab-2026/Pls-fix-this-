// Req 22: create a course offering with its lecture, tutorial and lab slots. The server owns the
// rules (rooms, instructors, the course's hours). An offering only says which sections exist; which
// students attend which is decided in the schedule templates. A new offering is always a draft.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { TermSelect, useTerms } from '../../components/schedule/TermSelect.jsx';
import {
  Button, Dialog, ErrorNotice, Field, Icon, Input, Notice, Panel, PersonAvatar, Select, Skeleton, useToast,
} from '../../components/ui';
import {
  MAJORS, SEMESTERS, generateSlotRows, groupsUnder, majorOf, majorsOf, meetingsText, newGroupRow,
  newSlotRow, offeringBody, hostMajor, majorPartitionOf, rowsForStructure,
} from './offeringFields.js';
// Step 4: the slots planned on a week
import { SlotPlanner } from './SlotPlanner.jsx';
import './offerings.css';
// The numbered steps and orange stepper (same look as the New course form)
import { FormStep, FormStepper } from '../../components/ui/FormStepper.jsx';
// The unfinished form is kept as a draft in this browser (leaving the page doesn't lose it)
import { draftTimeText, useDraftAutosave, useFormDraft } from '../../hooks/useFormDraft.js';
// One course for several semesters at once (DMET 502 for DMET 5 and CSEN 7): one offering per semester
import { multiSemesterBody, semesterGroupsText, semestersOf, suggestedAllGroups } from './offeringFields.js';
// Explaining where the tutorial groups come from (another course of the same students)
import { rangesText, renumberSections } from './offeringFields.js';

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
  // Quick setup folds: open while there are no meetings
  const [infoOpen, setInfoOpen] = useState(false); // "How this step works"
  const [quickOpenChoice, setQuickOpen] = useState(null);
  // The groups each major must have this semester and the course that set them (GET /group-structure:
  // { flexible, majors: [{ major, reference, partition, text }] }), and which lecture another major's
  // lecture group attends in a course for several majors ({ DMET: { 0: 2 } })
  const [structure, setStructure] = useState(null);
  const [shares, setShares] = useState({});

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
    setStructure(null);
    setShares({});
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

  // Every core course of a major has the same groups in a semester (CSEN 5's lecture groups and tutorial
  // groups; DMET 5's own). The server says what each major has and which course set it; a new offering
  // starts with exactly those groups. Only while the slots are untouched, so nothing typed is lost.
  async function matchStudyGroup(chosen, forGroups) {
    const run = ++matchRun.current;
    setStructure(null);
    setShares({});
    const untouched = slotsRef.current.every((r) => r.room.trim() === '');
    if (untouched && slotsRef.current.length > 0) {
      const fresh = [];
      slotsRef.current = fresh;
      setSemRowsRef.current(() => fresh);
    }
    if (!chosen || !termId || !forGroups.length) return;
    try {
      const found = await api.get('/course-offerings/group-structure', {
        termId,
        semester: forGroups[0].semester,
        majors: majorsOf(forGroups).join(','),
        courseCode: chosen.code,
      });
      if (run !== matchRun.current) return;
      setStructure(found);
      const rows = rowsForStructure(found, chosen);
      if (!rows.length || !slotsRef.current.every((r) => r.room.trim() === '')) return;
      // the semester's group numbers are kept as they are (the server compares them)
      setSemRowsRef.current(() => rows);
    } catch {
      // Only a convenience: without it the groups are made with Quick setup
    }
  }

  // Which of the host major's lectures another major's lecture group attends (a course for both majors)
  function chooseShare(major, index, lecture) {
    setShares((sh) => ({ ...sh, [major]: { ...(sh[major] ?? {}), [index]: lecture } }));
    const groupsThere = (structure?.majors.find((m) => m.major === major)?.partition[index] ?? []).map(String);
    setSemRows((rows) =>
      rows.map((r) => (r.type !== 'Lecture' && r.major === major && groupsThere.includes(String(r.groupNumber)) ? { ...r, lectureGroup: String(lecture) } : r))
    );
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

  // The explanation of the tutorial groups: the other course's split, and whether the lines still match it
  const studyGroupText = semGroups.length ? `${majorsOf(semGroups).join(' + ')} semester ${semGroups[0].semester}` : 'these students';
  // The semester's groups: electives and humanities may differ; a core course has, for each major that
  // already has groups this semester, exactly those (locked); a major with none yet is set by this course
  const flexibleCourse = ['elective', 'huma'].includes(course?.courseType);
  const host = hostMajor(majors);
  const majorStructures = (structure?.majors ?? []).filter((m) => majors.includes(m.major));
  const lockedMajors = flexibleCourse ? [] : majorStructures.filter((m) => m.reference).map((m) => m.major);
  const hostLocked = lockedMajors.includes(host);
  const isLockedRow = (row) => (row.type === 'Lecture' ? hostLocked : lockedMajors.includes(majorOf(row, majors)));
  const addMajors = majors.filter((m) => !lockedMajors.includes(m));
  // Quick setup is for groups this course may set: an elective, or a major nothing has set yet
  const quickMajor = severalMajors ? generateMajor : majors[0];
  const quickAllowed = !lockedMajors.includes(quickMajor);
  // How this course's groups compare with what each major must have
  const differs = majorStructures.filter((m) => m.reference && JSON.stringify(majorPartitionOf(semRows, m.major, majors)) !== JSON.stringify(m.partition));
  // The host major's lectures, for "DMET's lecture group attends CSEN's Lecture …"
  const lectureNumbers = [...new Set(semRows.filter((r) => r.type === 'Lecture').map((r) => Number(r.groupNumber)))].sort((a, b) => a - b);
  // Groups are numbered CSEN first only while this course sets every major's groups; once a major's
  // groups come from the semester their numbers are kept as they are (new ones go after the highest)
  const renumber = (rows) => (lockedMajors.length ? rows : renumberSections(rows, majors));
  const groupsLine = (m) => `${m.partition.length} lecture group${m.partition.length === 1 ? '' : 's'} with ${m.partition.flat().length} tutorial group${m.partition.flat().length === 1 ? '' : 's'}`;
  // Quick setup's open state: the person's choice, else the default. The browser also sends a toggle
  // event when a box first appears, so only a change from what is shown counts as a choice
  const quickOpen = quickOpenChoice ?? semRows.length === 0;
  // Semester tabs (groups in several semesters only): each with its rows
  const semesterTabs = severalSemesters
    ? semesterList.map((semester) => ({ semester, label: semesterGroupsText(groups, semester), rows: slots.filter((r) => semesterOfRow(r) === semester) }))
    : [];
  // Add a meeting from the planner's dialog: one new row of that type, group and major (the groups are
  // numbered again like Quick setup's, CSEN first); returns its key so the planner can open it
  const addMeeting = ({ type, groupNumber, lectureGroup, major }) => {
    const lecture = type === 'Lecture';
    const row = newSlotRow({
      type,
      groupNumber: String(groupNumber),
      lectureGroup: String(lectureGroup),
      maxCapacity: lecture ? '200' : '25',
      ...(lecture ? {} : { major }),
    });
    setSemRows((rows) => renumber([...rows, row]));
    return row.key;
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

          {infoOpen &&
            createPortal(
              // outside the offering's form (a form can't hold a form); its Enter doesn't submit the offering
              <div onSubmit={(e) => e.stopPropagation()}>
                <Dialog open wide title="How the slots step works" onClose={() => setInfoOpen(false)} cancelLabel="Close">
                  <div className="slots-help">
                    <ol className="slots-help-steps">
                      <li>
                        <strong>Create the groups</strong>
                        <span>
                          Open <em>Quick setup</em> and say how many tutorial groups each lecture group has, e.g. &ldquo;Lecture group 1
                          has 3 tutorial groups&rdquo;. You get the lecture and each group&apos;s tutorial and lab, as many a week as the
                          course&apos;s hours call for (2 hours = one meeting).{severalMajors ? ' Do it in each major’s tab.' : ''}
                        </span>
                      </li>
                      <li>
                        <strong>Place each meeting on the week</strong>
                        <span>
                          Click an empty time in the week and choose the meeting, the instructor, the room and the seats. Busy rooms and
                          instructors are checked before you place it. <em>Add a meeting</em>, under the lecture groups, tells you what is
                          still missing in which group.
                        </span>
                      </li>
                      <li>
                        <strong>Fix any clash</strong>
                        <span>A class with a red ring clashes. Click it and change its day, time, room or instructor under the week.</span>
                      </li>
                      <li>
                        <strong>Create the offering</strong>
                        <span>Once every meeting has a day, a time, a room and an instructor. It is saved as a draft to publish later.</span>
                      </li>
                    </ol>
                    {/* Why these groups: each major's, and which course set them */}
                    {majorStructures.length > 0 && (
                      <section className="slots-help-why">
                        <h3 className="text-title3">Why these lecture groups and tutorial groups?</h3>
                        <p>
                          At GUC a tutorial group is the same students in every course, so within a semester every core course of a major has
                          the same lecture groups and tutorial groups. The first core course of the major this term sets them.
                        </p>
                        <ul className="reference-split">
                          {majorStructures.map((m) => (
                            <li key={m.major}>
                              <strong>
                                {m.major} semester {structure.semester}
                              </strong>
                              {m.reference ? (
                                <>
                                  : {groupsLine(m)}, set by {m.reference.code} {m.reference.name}.{' '}
                                  {m.partition.map((g, i) => `Lecture group ${i + 1}: groups ${rangesText(g)}`).join('; ')}.
                                </>
                              ) : (
                                <>: none yet, so {courseCode} sets them (with Quick setup); the next core courses of {m.major} {structure.semester} follow.</>
                              )}
                            </li>
                          ))}
                        </ul>
                        {severalMajors && (
                          <p className="text-secondary">
                            {majors.join(' and ')} share {host}&apos;s lectures: each {majors.filter((m) => m !== host).join(' / ')} lecture group attends one of
                            them (you choose which). Tutorial groups are never shared.
                          </p>
                        )}
                        <p className="text-secondary">
                          {flexibleCourse
                            ? `${courseCode} is ${course?.courseType === 'huma' ? 'a humanities course' : 'an elective'}: not every student takes it, so it may have fewer or different groups (only a warning).`
                            : `${courseCode} is a core course: these groups are fixed here. A new tutorial group is added to every core course of the semester at once (Offerings → Add a tutorial group).`}
                        </p>
                        {differs.length > 0 && (
                          <Notice tone="warning" title="Your groups differ from the semester's">
                            {differs.map((m) => `${m.major}: ${m.partition.map((g) => rangesText(g)).join(' | ')} expected`).join('; ')}.
                          </Notice>
                        )}
                      </section>
                    )}
                  </div>
                </Dialog>
              </div>,
              document.body
            )}

          {shown === 'slots' && (
          <FormStep
            id="offering-step-slots"
            number={4}
            title="Slots"
            hint="Every weekly meeting of each group, placed on the week."
          >
            {/* Beside the step's title, on the right: how this step works (and why N groups), in a dialog */}
            <div className="slots-info">
              <Button size="sm" icon="info" onClick={() => setInfoOpen(true)}>
                How this step works
              </Button>
            </div>

            {/* Everything below uses the step's full width (under "4 Slots") */}
            <div className="slots-editor slots-wide">
              {/* The semester's groups for each major, and where they come from */}
              {majorStructures.length > 0 && (
                <div className="slots-structure" aria-label="The semester's groups">
                  {majorStructures.map((m) => (
                    <p key={m.major} className="slots-structure-line">
                      <strong>
                        {m.major} {structure.semester}:
                      </strong>{' '}
                      {m.reference ? (
                        <>
                          {groupsLine(m)}, set by {m.reference.code}
                          {flexibleCourse ? ' (an elective may differ)' : ': the same in every core course of the semester'}
                        </>
                      ) : (
                        <>no groups yet: {courseCode || 'this course'} sets them with Quick setup</>
                      )}
                    </p>
                  ))}
                  {/* In a course for several majors, each other major's lecture group attends one of the host's lectures */}
                  {severalMajors &&
                    majorStructures
                      .filter((m) => m.major !== host && m.partition.length)
                      .flatMap((m) =>
                        m.partition.map((groups, i) => {
                          const current = Number(semRows.find((r) => r.type !== 'Lecture' && r.major === m.major && groups.includes(Number(r.groupNumber)))?.lectureGroup);
                          return (
                            <label key={`${m.major}-${i}`} className="slots-share">
                              <span>
                                {m.major} lecture group {i + 1} (groups {rangesText(groups)}) attends {host}&apos;s
                              </span>
                              <Select
                                value={current || ''}
                                onChange={(e) => chooseShare(m.major, i, Number(e.target.value))}
                                aria-label={`${m.major} lecture group ${i + 1} attends`}
                              >
                                {lectureNumbers.map((n) => (
                                  <option key={n} value={n}>
                                    Lecture {n}
                                  </option>
                                ))}
                              </Select>
                            </label>
                          );
                        })
                      )}
                </div>
              )}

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
                  {hostLocked
                    ? `The lectures are ${host} ${structure?.semester}'s lecture groups; here you give each lecture its day, period, room and instructor.`
                    : `Lectures are shared by ${majors.join(' and ')}. Quick setup in a major's tab creates them too; here you give each lecture its day, period, room and instructor.`}
                </p>
              ) : !quickAllowed ? null : (
              /* Quick setup: "Lecture group 1 has 10 tutorial groups" makes the rows for that lecture group */
              <details
                className="slots-quick slots-fold"
                open={quickOpen}
                onToggle={(e) => e.currentTarget.open !== quickOpen && setQuickOpen(e.currentTarget.open)}
              >
                <summary className="slots-quick-head slots-fold-summary">
                  <Icon name="plus" size={16} />
                  <span className="slots-quick-title">Quick setup</span>
                </summary>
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
                    onClick={() => setSemRows((rows) => renumber(generateSlotRows(rows, course, Number(generate.lectureGroup), Number(generate.count), generateMajor, majors)))}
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
              </details>
              )}

              {/* The meetings on a week (the GUC timetable): by lecture group and tutorial group on the left,
                  the lecture group's week on the right, the picked class editable under it */}
              <SlotPlanner
                rows={semRows}
                majors={majors}
                severalMajors={severalMajors}
                filter={severalMajors ? slotTab : null}
                instructors={chosenInstructors}
                instructorOf={instructorOf}
                termId={termId}
                onChange={setSlot}
                onRemove={(key) => setSemRows((rows) => renumber(rows.filter((r) => r.key !== key)))}
                course={course}
                onAdd={addMeeting}
                canAdd={flexibleCourse || addMajors.length > 0}
                isLocked={isLockedRow}
                addMajors={flexibleCourse ? majors : addMajors}
                lecturesAddable={flexibleCourse || !hostLocked}
              />

              <div className="slots-footer">
                <span className="text-footnote text-secondary" aria-live="polite">
                  {slots.length} meeting{slots.length === 1 ? '' : 's'}
                  {slotsMissing > 0 ? ` · ${slotsMissing} still need${slotsMissing === 1 ? 's' : ''} a day, period, room or instructor` : ' · all filled in'}
                </span>
              </div>
            </div>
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
