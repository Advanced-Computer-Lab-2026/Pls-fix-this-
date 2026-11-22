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
import { Button, Field, Icon, Input, Notice, Panel, Select, Skeleton, useToast } from '../../components/ui';
import {
  DAYS, MAJORS, PERIODS, SEMESTERS, SLOT_TYPES, generateSlotRows, groupsUnder, majorOf, majorsOf, meetingsText, newGroupRow,
  newSlotRow, offeringBody, previewSlots, rowsLike, suggestedGroups,
} from './offeringFields.js';
import './offerings.css';

export function OfferingFormPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [query] = useQueryState();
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

  const [courseCode, setCourseCode] = useState('');
  const [instructorIds, setInstructorIds] = useState([]);
  const [groups, setGroups] = useState([newGroupRow()]);
  const [slots, setSlots] = useState([newSlotRow()]);
  const [generate, setGenerate] = useState({ lectureGroup: '1', count: '2', major: '' });
  const majors = majorsOf(groups);
  const severalMajors = majors.length > 1;
  const generateMajor = severalMajors ? (majors.includes(generate.major) ? generate.major : majors[0]) : '';
  const [matched, setMatched] = useState(null);
  const slotsRef = useRef(slots);
  slotsRef.current = slots;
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
    const suggested = suggestedGroups(courses.find((c) => c.code === code));
    if (suggested.length) setGroups(suggested);
  }

  // A study group that already has an offering this term: the next course for it starts with the
  // same lecture and tutorial groups. Only while the slots are untouched, so nothing typed is lost.
  async function matchStudyGroup(chosen, forGroups) {
    const run = ++matchRun.current;
    setMatched(null);
    const untouched = slotsRef.current.every((r) => r.room.trim() === '');
    if (untouched && slotsRef.current.length > 1) {
      const fresh = [newSlotRow()];
      slotsRef.current = fresh;
      setSlots(fresh);
    }
    if (!chosen || !termId) return;
    try {
      const { offerings } = await api.get('/course-offerings', { termId });
      const groupCount = (o) => o.groupCounts?.Tutorial ?? o.groupCounts?.Lab ?? 0;
      const reference = offerings
        .filter((o) => o.course.code !== chosen.code)
        .filter((o) => o.eligibleGroups.some((g) => forGroups.some((r) => r.major === g.major && Number(r.semester) === g.semester)))
        .sort((a, b) => groupCount(b) - groupCount(a))[0];
      if (!reference || run !== matchRun.current) return;
      const { offering } = await api.get(`/course-offerings/${reference._id}`);
      const like = rowsLike(offering.slots, chosen);
      if (!like.rows.length || run !== matchRun.current) return;
      if (!slotsRef.current.every((r) => r.room.trim() === '')) return;
      setSlots(like.rows);
      setGenerate((g) => ({ ...g, count: String(groupsUnder(like.rows, g.lectureGroup, g.major, majorsOf(forGroups))) }));
      setMatched({ code: offering.course.code, lectureGroups: like.lectureGroups, groups: like.groups });
    } catch {
      // Only a convenience: without it the rows are made by hand
    }
  }

  const groupsKey = groups.map((r) => `${r.major}-${r.semester}`).join(',');
  useEffect(() => {
    if (!courses) return;
    matchStudyGroup(courses.find((c) => c.code === courseCode), groups);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseCode, groupsKey, termId, courses]);

  function toggleInstructor(id) {
    setInstructorIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
    setSlots((rows) => rows.map((r) => (r.instructorId === id ? { ...r, instructorId: '' } : r)));
  }
  const setGroup = (key, change) => setGroups((rows) => rows.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const setSlot = (key, change) => setSlots((rows) => rows.map((r) => (r.key === key ? { ...r, ...change } : r)));
  // A new row repeats the last one: groups are usually entered in runs
  const addSlot = () =>
    setSlots((rows) => {
      const last = rows[rows.length - 1];
      return [
        ...rows,
        newSlotRow(last ? { type: last.type, groupNumber: String(Number(last.groupNumber) + 1), lectureGroup: last.lectureGroup, day: last.day, period: last.period, maxCapacity: last.maxCapacity } : {}),
      ];
    });

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const { offering, warnings } = await api.post(
        '/course-offerings',
        offeringBody({ courseCode, termId, instructorIds, groups, slots: slots.map((r) => ({ ...r, instructorId: instructorOf(r) })) })
      );
      toast.success(`${offering.course.code} offering created as a draft`);
      navigate(`/admin/offerings/${offering._id}`, { state: { warnings } });
    } catch (e) {
      setError(e.message);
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
  const canSave = Boolean(courseCode && termId && instructorIds.length) && !missingInstructor;

  return (
    <>
      <PageHeader title="New offering" subtitle="A catalogue course given in one term. It starts as a draft." back={back} />
      <form onSubmit={submit} noValidate>
        <Panel padded={false}>
          {error && (
            <div className="form-errors">
              <Notice tone="danger" title="The offering couldn’t be created">
                {error}
              </Notice>
            </div>
          )}

          <fieldset className="form-section">
            <div className="form-section-head">
              <legend className="text-title3">Course and term</legend>
              <p className="text-footnote text-secondary">{meetingsText(course) || 'Which course, in which term.'}</p>
            </div>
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
          </fieldset>

          <fieldset className="form-section">
            <div className="form-section-head">
              <legend className="text-title3">Instructors</legend>
              <p className="text-footnote text-secondary">At least one. Nobody can teach two slots at the same time.</p>
            </div>
            <div className="form-fields">
              {!instructors ? (
                <Skeleton width="60%" />
              ) : instructors.length === 0 ? (
                <Notice>No instructors exist yet.</Notice>
              ) : (
                <div className="chip-group is-wide">
                  {instructors.map((i) => (
                    <label key={i._id} className="chip">
                      <input type="checkbox" checked={instructorIds.includes(i._id)} onChange={() => toggleInstructor(i._id)} />
                      {instructorIds.includes(i._id) && <Icon name="check" size={15} />}
                      {i.name}
                    </label>
                  ))}
                </div>
              )}
            </div>
          </fieldset>

          <fieldset className="form-section">
            <div className="form-section-head">
              <legend className="text-title3">Eligible groups</legend>
              <p className="text-footnote text-secondary">Who may take it. All groups are in the same semester.</p>
            </div>
            <div className="stack-sm">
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
                <Button size="sm" icon="plus" onClick={() => setGroups((rows) => [...rows, newGroupRow({ major: 'DMET', semester: rows[0]?.semester ?? '1' })])}>
                  Add a group
                </Button>
              </div>
            </div>
          </fieldset>

          <fieldset className="form-section">
            <div className="form-section-head">
              <legend className="text-title3">Slots</legend>
              <p className="text-footnote text-secondary">
                One row per weekly meeting. Tutorials and labs name the lecture group their students attend.
              </p>
            </div>
            <div className="stack-sm">
              {matched && (
                <Notice tone="info">
                  These rows match <strong className="tabular">{matched.code}</strong> in this term: {matched.lectureGroups} lecture group
                  {matched.lectureGroups === 1 ? '' : 's'} and {matched.groups} tutorial group{matched.groups === 1 ? '' : 's'}. Give each its day,
                  period and room.
                </Notice>
              )}

              {/* "Lecture group 1 has 10 tutorial groups": sets the rows for that lecture group */}
              <div className="form-fields">
                <Field label="Lecture group">
                  <Input
                    type="number"
                    min="1"
                    inputMode="numeric"
                    value={generate.lectureGroup}
                    onChange={(e) => setGenerate((g) => ({ ...g, lectureGroup: e.target.value, count: String(groupsUnder(slots, e.target.value, generateMajor, majors) || 2) }))}
                  />
                </Field>
                {severalMajors && (
                  <Field label="For">
                    <Select
                      value={generateMajor}
                      onChange={(e) => setGenerate((g) => ({ ...g, major: e.target.value, count: String(groupsUnder(slots, g.lectureGroup, e.target.value, majors)) }))}
                    >
                      {majors.map((m) => (
                        <option key={m}>{m}</option>
                      ))}
                    </Select>
                  </Field>
                )}
                <Field label={`${severalMajors ? `${generateMajor} t` : 'T'}utorial groups it has`} hint="Missing groups are added, extra ones removed.">
                  <Input type="number" min="0" max="40" inputMode="numeric" value={generate.count} onChange={(e) => setGenerate((g) => ({ ...g, count: e.target.value }))} />
                </Field>
                <div className="inline align-control">
                  <Button
                    onClick={() => setSlots((rows) => generateSlotRows(rows, course, Number(generate.lectureGroup), Number(generate.count), generateMajor, majors))}
                    disabled={!(Number(generate.lectureGroup) >= 1) || !(Number(generate.count) >= 0) || Number(generate.count) > 40}
                  >
                    Apply
                  </Button>
                </div>
              </div>

              <div className="slot-rows">
                {slots.map((row) => (
                  <div key={row.key} className="slot-row">
                    <Field label="Type">
                      <Select value={row.type} onChange={(e) => setSlot(row.key, { type: e.target.value })}>
                        {SLOT_TYPES.map((t) => (
                          <option key={t}>{t}</option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Group">
                      <Input type="number" min="1" inputMode="numeric" value={row.groupNumber} onChange={(e) => setSlot(row.key, { groupNumber: e.target.value })} />
                    </Field>
                    <Field label="Lecture">
                      <Input
                        type="number"
                        min="1"
                        inputMode="numeric"
                        value={row.type === 'Lecture' ? '' : row.lectureGroup}
                        disabled={row.type === 'Lecture'}
                        onChange={(e) => setSlot(row.key, { lectureGroup: e.target.value })}
                      />
                    </Field>
                    <Field label="Day">
                      <Select value={row.day} onChange={(e) => setSlot(row.key, { day: e.target.value })}>
                        {DAYS.map((d) => (
                          <option key={d.key} value={d.key}>
                            {d.label}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Period">
                      <Select value={row.period} onChange={(e) => setSlot(row.key, { period: e.target.value })}>
                        {PERIODS.map((p) => (
                          <option key={p.number} value={p.number}>
                            {p.startTime}–{p.endTime}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Room">
                      <Input value={row.room} onChange={(e) => setSlot(row.key, { room: e.target.value })} placeholder="C7.203" />
                    </Field>
                    {severalMajors && row.type !== 'Lecture' ? (
                      <Field label="For">
                        <Select value={majorOf(row, majors)} onChange={(e) => setSlot(row.key, { major: e.target.value })}>
                          {majors.map((m) => (
                            <option key={m}>{m}</option>
                          ))}
                        </Select>
                      </Field>
                    ) : (
                      <Field label="Instructor">
                        <Select value={instructorOf(row)} onChange={(e) => setSlot(row.key, { instructorId: e.target.value })}>
                          <option value="">Choose…</option>
                          {chosenInstructors.map((i) => (
                            <option key={i._id} value={i._id}>
                              {i.name}
                            </option>
                          ))}
                        </Select>
                      </Field>
                    )}
                    <Field label="Seats">
                      <Input type="number" min="0" inputMode="numeric" value={row.maxCapacity} onChange={(e) => setSlot(row.key, { maxCapacity: e.target.value })} />
                    </Field>
                    <Button
                      variant="plain"
                      iconOnly
                      icon="trash"
                      label={`Remove ${row.type} ${row.groupNumber}`}
                      onClick={() => setSlots((rows) => rows.filter((r) => r.key !== row.key))}
                      disabled={slots.length === 1}
                    />
                  </div>
                ))}
              </div>
              <div>
                <Button size="sm" icon="plus" onClick={addSlot}>
                  Add a slot
                </Button>
              </div>
            </div>
          </fieldset>

          <fieldset className="form-section">
            <div className="form-section-head">
              <legend className="text-title3">Week so far</legend>
              <p className="text-footnote text-secondary">Rows with a room, on the timetable.</p>
            </div>
            <WeeklySchedule slots={previewSlots(slots, course)} emptyText="Give a slot a room to see it here." />
          </fieldset>

          <div className="form-actions">
            {!canSave && (
              <span className="form-actions-note text-footnote text-secondary">
                {courseCode && termId && instructorIds.length && missingInstructor ? 'Give every slot an instructor.' : 'Choose a course, a term and an instructor.'}
              </span>
            )}
            <Button variant="secondary" onClick={() => navigate(back.to)}>
              Cancel
            </Button>
            <Button type="submit" variant="success" loading={saving} disabled={!canSave}>
              Create offering
            </Button>
          </div>
        </Panel>
      </form>
    </>
  );
}
