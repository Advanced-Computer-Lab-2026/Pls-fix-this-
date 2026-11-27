// The New offering form as the walkthrough shows it: the same components and classes as the real
// form (FormStepper, Panel, FormStep, Select, the term picker, InstructorPicker, Quick setup,
// SlotPlanner, the form-actions bar), filled with a sample offering (CSEN 401 in Spring 2026/2027).
// Nothing is saved and nothing is fetched. The walkthrough drives it like a person would: real clicks,
// typing and choices sent to these elements, plus place() for putting a meeting on the week.
//   scene: 0 course, 1 instructors, 2 groups, 3 slots (set up and place), 4 slots (edit by hand),
//   5 create; each starts where the last one ended
//   ref: { place(type, group, change), openPlace(day, period, type, group), setCreating(bool), setCreated(bool) }
import { useImperativeHandle, useState } from 'react';
import { Button, Field, FilterSelect, Icon, Input, Notice, Panel, Select } from '../../components/ui';
import { FormStep, FormStepper } from '../../components/ui/FormStepper.jsx';
import { InstructorPicker } from './InstructorPicker.jsx';
import { SlotPlanner } from './SlotPlanner.jsx';
import { DAYS, PERIODS, generateSlotRows, meetingsText, newGroupRow, SEMESTERS, MAJORS } from './offeringFields.js';

export const DEMO_COURSES = [
  { code: 'CSEN 301', name: 'Data Structures', lectureHours: 4, tutorialHours: 2, labHours: 2 },
  { code: 'CSEN 401', name: 'Computer Architecture', lectureHours: 4, tutorialHours: 2, labHours: 2 },
  { code: 'CSEN 403', name: 'Concepts of Programming Languages', lectureHours: 4, tutorialHours: 2, labHours: 0 },
  { code: 'CSEN 501', name: 'Databases I', lectureHours: 4, tutorialHours: 2, labHours: 2 },
];
export const DEMO_TERMS = [
  { value: 'winter', label: 'Winter 2026/2027' },
  { value: 'spring', label: 'Spring 2026/2027' },
];
const INSTRUCTORS = [
  { _id: 'i1', name: 'Dr. Amr Talaat', email: 'amr.talaat@guc.edu.eg' },
  { _id: 'i2', name: 'Eng. Nada Samy', email: 'nada.samy@guc.edu.eg' },
  { _id: 'i3', name: 'Dr. Nadia Fouad', email: 'nadia.fouad@guc.edu.eg' },
  { _id: 'i4', name: 'Eng. Nadeen Adel', email: 'nadeen.adel@guc.edu.eg' },
  { _id: 'i5', name: 'Eng. Omar Hany', email: 'omar.hany@guc.edu.eg' },
  { _id: 'i6', name: 'Dr. Mona Saleh', email: 'mona.saleh@guc.edu.eg' },
];
const STEP_TITLES = ['Course and term', 'Instructors', 'Eligible groups', 'Slots'];
const CSEN_401 = DEMO_COURSES[1];

// The rows Quick setup makes for "lecture group 1 has 2 tutorial groups", and the same rows all placed
const quickRows = () => generateSlotRows([], CSEN_401, 1, 2, '', ['CSEN']);
const PLACED = [
  { day: 'Sat', period: '1', room: 'H13', instructorId: 'i3' },
  { day: 'Mon', period: '1', room: 'H13', instructorId: 'i3' },
  { day: 'Sun', period: '2', room: 'C7.203', instructorId: 'i2' },
  { day: 'Sun', period: '3', room: 'C6.205', instructorId: 'i2' },
  { day: 'Tue', period: '2', room: 'C7.203', instructorId: 'i2' },
  { day: 'Tue', period: '3', room: 'C6.205', instructorId: 'i2' },
];
const placedRows = () => quickRows().map((r, i) => ({ ...r, ...PLACED[i] }));

function startOf(scene) {
  return {
    courseCode: scene >= 1 ? 'CSEN 401' : '',
    termId: scene >= 1 ? 'spring' : '',
    instructorIds: scene >= 2 ? ['i3', 'i2'] : [],
    groups: scene >= 1 ? [newGroupRow({ major: 'CSEN', semester: '4' })] : [],
    rows: scene >= 4 ? placedRows() : [],
  };
}

export function OfferingWalkthroughDemo({ scene, ref }) {
  const [state, setState] = useState(() => startOf(scene));
  const [generate, setGenerate] = useState({ lectureGroup: '1', count: '2' });
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState(false);
  // The place dialog (clicking an empty time), drawn inside the demo: { day, period, key, instructorId, room, seats }
  const [placing, setPlacing] = useState(null);
  const { courseCode, termId, instructorIds, groups, rows } = state;
  const set = (patch) => setState((s) => ({ ...s, ...patch }));
  const course = DEMO_COURSES.find((c) => c.code === courseCode);
  const stepIndex = Math.min(scene, 3);
  const lastStep = stepIndex === 3;

  useImperativeHandle(ref, () => ({
    // put the first row matching (type, group) on the week, like the place dialog does
    place: (type, groupNumber, change) =>
      setState((s) => {
        const i = s.rows.findIndex((r) => r.type === type && String(r.groupNumber) === String(groupNumber) && !r.day);
        if (i < 0) return s;
        const next = [...s.rows];
        next[i] = { ...next[i], ...change };
        return { ...s, rows: next };
      }),
    // clicking an empty time: the place dialog, with the picked meeting already chosen
    openPlace: (day, period, type, groupNumber) =>
      setState((s) => {
        const row = s.rows.find((r) => r.type === type && String(r.groupNumber) === String(groupNumber) && !r.day) ?? s.rows[0];
        setPlacing({ day, period: String(period), key: row?.key ?? '', instructorId: '', room: '', seats: row?.maxCapacity ?? '' });
        return s;
      }),
    setCreating,
    setCreated,
  }));
  const placeRow = rows.find((r) => r.key === placing?.key);
  const placeTime = placing
    ? `${DAYS.find((d) => d.key === placing.day)?.label} ${PERIODS.find((p) => String(p.number) === placing.period)?.startTime}`
    : '';

  const steps = [
    { id: 'course', title: STEP_TITLES[0], done: Boolean(courseCode && termId) },
    { id: 'instructors', title: STEP_TITLES[1], done: instructorIds.length > 0 },
    { id: 'groups', title: STEP_TITLES[2], done: groups.length > 0 },
    { id: 'slots', title: STEP_TITLES[3], done: rows.length > 0 && rows.every((r) => r.day && r.period && r.room && r.instructorId) },
  ];
  const term = DEMO_TERMS.find((t) => t.value === termId);
  const summary = [
    courseCode || 'No course yet',
    term?.label || 'no term yet',
    instructorIds.length ? `${instructorIds.length} instructor${instructorIds.length === 1 ? '' : 's'}` : 'no instructor yet',
    groups.map((g) => `${g.major} sem ${g.semester}`).join(', ') || 'no group yet',
    `${rows.length} slot${rows.length === 1 ? '' : 's'}`,
  ];
  const chosen = INSTRUCTORS.filter((i) => instructorIds.includes(i._id));
  const missing = rows.filter((r) => !(r.day && r.period && r.room && r.instructorId)).length;

  return (
    <div className="wt-demo">
      <FormStepper steps={steps} idPrefix="wt-step" label="Offering form steps" current={stepIndex} onSelect={() => {}} />
      <Panel padded={false}>
        {created && (
          <div className="form-errors" data-wt="created">
            <Notice tone="success" title="Offering created">
              CSEN 401 · Spring 2026/2027 is saved as a draft. Publish it from Course offerings when it is ready for scheduling.
            </Notice>
          </div>
        )}

        {stepIndex === 0 && (
          <FormStep number={1} title="Course and term" hint={meetingsText(course) || 'Which course, in which term.'}>
            <div className="form-fields">
              <Field label="Course">
                <span data-wt="course">
                  <Select
                    value={courseCode}
                    onChange={(e) =>
                      set({ courseCode: e.target.value, groups: e.target.value ? [newGroupRow({ major: 'CSEN', semester: '4' })] : [] })
                    }
                  >
                    <option value="">Choose a course…</option>
                    {DEMO_COURSES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} {c.name}
                      </option>
                    ))}
                  </Select>
                </span>
              </Field>
              <span data-wt="term">
                <FilterSelect
                  label="Term"
                  value={termId}
                  anyLabel="Choose a term"
                  onChange={(v) => set({ termId: v })}
                  options={DEMO_TERMS}
                  className="filter-select-term"
                />
              </span>
            </div>
          </FormStep>
        )}

        {stepIndex === 1 && (
          <FormStep number={2} title="Instructors" hint="At least one. Nobody can teach two slots at the same time.">
            <div className="stack-sm">
              <InstructorPicker
                instructors={INSTRUCTORS}
                chosenIds={instructorIds}
                onToggle={(id) =>
                  set({ instructorIds: instructorIds.includes(id) ? instructorIds.filter((x) => x !== id) : [...instructorIds, id] })
                }
              />
            </div>
          </FormStep>
        )}

        {stepIndex === 2 && (
          <FormStep number={3} title="Eligible groups" hint="Who may take it. Groups in different semesters become one offering per semester.">
            <div className="stack-sm">
              {groups.map((row) => (
                <div key={row.key} className="offering-group-row" data-wt="group">
                  <Select aria-label="Major" value={row.major} onChange={() => {}}>
                    {MAJORS.map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </Select>
                  <Select aria-label="Semester" value={row.semester} onChange={() => {}}>
                    {SEMESTERS.map((n) => (
                      <option key={n} value={n}>
                        Semester {n}
                      </option>
                    ))}
                  </Select>
                  <Button variant="plain" iconOnly icon="close" label="Remove" disabled={groups.length === 1} />
                </div>
              ))}
              <div>
                <span data-wt="add-group" className="wt-inline">
                  <Button size="sm" icon="plus">
                    Add a group
                  </Button>
                </span>
              </div>
            </div>
          </FormStep>
        )}

        {stepIndex === 3 && (
          <FormStep number={4} title="Slots" hint="Every weekly meeting of each group, placed on the week.">
            <div className="slots-info">
              <Button size="sm" icon="info">
                How this step works
              </Button>
            </div>
            <div className="slots-editor slots-wide">
              <details className="slots-quick slots-fold" open={rows.length === 0}>
                <summary className="slots-quick-head slots-fold-summary">
                  <Icon name="plus" size={16} />
                  <span className="slots-quick-title">Quick setup</span>
                </summary>
                <div className="slots-quick-sentence">
                  <span>Lecture group</span>
                  <Input aria-label="Lecture group" type="number" value={generate.lectureGroup} onChange={(e) => setGenerate((g) => ({ ...g, lectureGroup: e.target.value }))} />
                  <span>has</span>
                  <Input aria-label="Tutorial groups it has" type="number" value={generate.count} onChange={(e) => setGenerate((g) => ({ ...g, count: e.target.value }))} />
                  <span>tutorial groups</span>
                  <span data-wt="quick" className="wt-inline">
                    <Button size="sm" onClick={() => set({ rows: quickRows() })} disabled={rows.length > 0}>
                      {rows.length ? 'Already 2 groups' : 'Create lecture 1 + 2 groups'}
                    </Button>
                  </span>
                </div>
                <p className="text-footnote text-secondary">More lecture groups? Change the first number and click again.</p>
              </details>

              {rows.length > 0 && (
                <SlotPlanner
                  rows={rows}
                  majors={['CSEN']}
                  severalMajors={false}
                  filter={null}
                  instructors={chosen}
                  instructorOf={(row) => row.instructorId}
                  termId={null}
                  onChange={(key, change) => set({ rows: rows.map((r) => (r.key === key ? { ...r, ...change } : r)) })}
                  onRemove={(key) => set({ rows: rows.filter((r) => r.key !== key) })}
                  course={course}
                  onAdd={() => null}
                  canAdd
                />
              )}

              {/* The place dialog, as the app shows it after clicking an empty time */}
              {placing && (
                <div className="wt-place" data-wt="place" role="dialog" aria-label="Place a meeting">
                  <h3 className="wt-place-title">Place a meeting · {placeTime}</h3>
                  <p className="text-footnote text-secondary">Lecture group 1</p>
                  <Field label="Meeting">
                    <span data-wt="place-meeting">
                      <Select value={placing.key} onChange={(e) => setPlacing((p) => ({ ...p, key: e.target.value }))}>
                        {rows.map((r) => (
                          <option key={r.key} value={r.key}>
                            {r.type} {r.groupNumber}
                          </option>
                        ))}
                      </Select>
                    </span>
                  </Field>
                  <Field label="Instructor">
                    <span data-wt="place-instructor">
                      <Select value={placing.instructorId} onChange={(e) => setPlacing((p) => ({ ...p, instructorId: e.target.value }))}>
                        <option value="">Choose…</option>
                        {chosen.map((i) => (
                          <option key={i._id} value={i._id}>
                            {i.name}
                          </option>
                        ))}
                      </Select>
                    </span>
                  </Field>
                  <div className="form-fields">
                    <Field label="Room">
                      <span data-wt="place-room">
                        <Input value={placing.room} onChange={(e) => setPlacing((p) => ({ ...p, room: e.target.value }))} placeholder="e.g. C7.203" />
                      </span>
                    </Field>
                    <Field label="Seats">
                      <Input value={placing.seats} onChange={() => {}} />
                    </Field>
                  </div>
                  {placing.room && placing.instructorId ? (
                    <Notice tone="success">No clash with the rooms, the instructors or the same students.</Notice>
                  ) : (
                    <p className="text-footnote text-secondary">Choose the instructor and the room; clashes are checked before placing.</p>
                  )}
                  <div className="wt-place-actions">
                    <Button size="sm" variant="secondary" onClick={() => setPlacing(null)}>
                      Cancel
                    </Button>
                    <span data-wt="place-submit" className="wt-inline">
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={!placeRow || !placing.room || !placing.instructorId}
                        onClick={() => {
                          set({ rows: rows.map((r) => (r.key === placing.key ? { ...r, day: placing.day, period: placing.period, room: placing.room, instructorId: placing.instructorId } : r)) });
                          setPlacing(null);
                        }}
                      >
                        Place
                      </Button>
                    </span>
                  </div>
                </div>
              )}

              <div className="slots-footer">
                <span className="text-footnote text-secondary">
                  {rows.length} meeting{rows.length === 1 ? '' : 's'}
                  {missing > 0 ? ` · ${missing} still need${missing === 1 ? 's' : ''} a day, period, room or instructor` : rows.length ? ' · all filled in' : ''}
                </span>
              </div>
            </div>
          </FormStep>
        )}

        <div className="form-actions">
          <p className="offering-summary text-footnote">
            {summary.map((part, i) => (
              <span key={i} className={i === 0 ? 'offering-summary-code tabular' : undefined}>
                {part}
              </span>
            ))}
          </p>
          <Button variant="secondary">Cancel</Button>
          {stepIndex > 0 && (
            <Button variant="secondary" icon="chevron-left">
              Back
            </Button>
          )}
          <span data-wt="next" className="wt-inline">
            {lastStep ? (
              <Button variant="success" loading={creating} disabled={!steps[3].done || created}>
                {created ? (
                  <>
                    <Icon name="check" size={16} /> Created
                  </>
                ) : (
                  'Create offering'
                )}
              </Button>
            ) : (
              <Button variant="primary" disabled={!steps[stepIndex].done}>
                Next: {STEP_TITLES[stepIndex + 1]}
              </Button>
            )}
          </span>
        </div>
      </Panel>
    </div>
  );
}
