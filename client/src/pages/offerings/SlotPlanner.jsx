// Req 22, step 4 of the New offering form: the slots planned on a week, like the GUC timetable.
//   - left: the meetings, by lecture group, then by tutorial group (each opens to its tutorial and lab)
//   - right: the week of one lecture group with every group's classes in it (group, type, room,
//     instructor); the open group stands out. An empty time places a meeting there (a small dialog
//     asks for the meeting, instructor, room and seats, and checks for clashes first)
//   - under the week: the picked class, editable by hand, with the same clash check
// It works on the form's own rows (the same ones Quick setup makes and the form sends), so the
// server still checks everything when the offering is created. The term's other slots come from
// GET /course-offerings/term-slots, for room and instructor clashes before saving.
//   rows: the open semester's rows; majors / severalMajors: the offering's majors; filter: the open
//   major tab ('lectures', a major, or null); instructors: the offering's instructors (step 2);
//   instructorOf(row); termId; onChange(key, change); onRemove(key); course: its weekly hours (what each
//   group needs); onAdd({ type, groupNumber, lectureGroup, major }) -> the new row's key
//   canAdd: Add a meeting is offered (electives, humanities, or a major whose groups this course sets);
//   isLocked(row): its group is the semester's (a core course): only its time, room, instructor and seats
//   change here; addMajors / lecturesAddable: what Add a meeting may add
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { Button, Dialog, Field, Input, Notice, Select } from '../../components/ui';
import { DAYS, PERIODS, SLOT_TYPES, dayLabel, majorOf } from './offeringFields.js';

const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th'];
const lectureGroupOf = (row) => Number(row.type === 'Lecture' ? row.groupNumber : row.lectureGroup) || 0;
const periodOf = (period) => PERIODS.find((p) => String(p.number) === String(period));
const timeText = (day, period) => {
  const p = periodOf(period);
  return p ? `${dayLabel(day)} ${p.startTime}–${p.endTime}` : '';
};
const sameRoom = (a, b) => Boolean(a?.trim() && b?.trim()) && a.trim().toUpperCase() === b.trim().toUpperCase();

// Everything that clashes with a row at its day and period (the server's own checks): a room or an
// instructor already used then (in the term or in this offering), or the same students twice
export function slotClashes(row, rows, termSlots, { instructorOf, nameOf, labelOf }) {
  const period = periodOf(row.period);
  if (!row.day || !period) return [];
  const instructor = instructorOf(row);
  const out = [];
  for (const t of termSlots ?? []) {
    if (t.day !== row.day || t.startTime !== period.startTime) continue;
    if (sameRoom(row.room, t.room)) out.push(`Room "${t.room}" already occupied by "${t.courseCode} ${t.type} ${t.groupNumber}"`);
    if (instructor && String(t.instructorId) === String(instructor)) out.push(`${t.instructorName} teaches ${t.courseCode} ${t.type} ${t.groupNumber}`);
  }
  const lg = lectureGroupOf(row);
  for (const o of rows) {
    if (o.key === row.key || o.day !== row.day || String(o.period) !== String(row.period)) continue;
    const sameStudents =
      lectureGroupOf(o) === lg && (row.type === 'Lecture' || o.type === 'Lecture' || String(o.groupNumber) === String(row.groupNumber));
    if (sameStudents) out.push(`${labelOf(o)} is then (same students)`);
    if (sameRoom(row.room, o.room)) out.push(`Room "${o.room.trim().toUpperCase()}" already occupied by "${labelOf(o)}"`);
    if (instructor && instructorOf(o) === instructor) out.push(`${nameOf(instructor)} teaches ${labelOf(o)}`);
  }
  return [...new Set(out)];
}

// What each lecture group and tutorial group still lacks, from the course's weekly hours (2 hours = one
// meeting a week): [{ lectureGroup, type, groupNumber, major, missing }]
export function missingMeetings(rows, course, majors) {
  if (!course) return [];
  const need = { Lecture: Math.ceil((course.lectureHours ?? 0) / 2), Tutorial: Math.ceil((course.tutorialHours ?? 0) / 2), Lab: Math.ceil((course.labHours ?? 0) / 2) };
  const out = [];
  const lectureGroups = [...new Set(rows.map(lectureGroupOf))].filter(Boolean).sort((a, b) => a - b);
  for (const lg of lectureGroups) {
    const lectures = rows.filter((r) => r.type === 'Lecture' && lectureGroupOf(r) === lg).length;
    if (lectures < need.Lecture) out.push({ lectureGroup: lg, type: 'Lecture', groupNumber: lg, major: '', missing: need.Lecture - lectures });
    const sections = rows.filter((r) => r.type !== 'Lecture' && lectureGroupOf(r) === lg);
    const groups = [...new Set(sections.map((r) => String(r.groupNumber)))].sort((a, b) => Number(a) - Number(b));
    for (const g of groups) {
      const mine = sections.filter((r) => String(r.groupNumber) === g);
      for (const type of ['Tutorial', 'Lab']) {
        const have = mine.filter((r) => r.type === type).length;
        if (have < need[type]) out.push({ lectureGroup: lg, type, groupNumber: Number(g), major: majorOf(mine[0], majors), missing: need[type] - have });
      }
    }
  }
  return out;
}

export function SlotPlanner({
  rows, majors, severalMajors, filter, instructors, instructorOf, termId, onChange, onRemove, course, onAdd,
  canAdd = true, isLocked = () => false, addMajors = majors, lecturesAddable = true,
}) {
  const { data: termSlots } = useLoad(
    () => (termId ? api.get('/course-offerings/term-slots', { termId }).then((d) => d.slots).catch(() => []) : Promise.resolve([])),
    [termId]
  );
  const [open, setOpen] = useState(() => new Set(['lg1']));
  const [focusLg, setFocusLg] = useState(1);
  const [focusGroup, setFocusGroup] = useState(null);
  const [selectedKey, setSelectedKey] = useState(null);
  // The full editor under the week opens only on Edit; a picked class otherwise shows one summary line
  const [editingKey, setEditingKey] = useState(null);
  const [placing, setPlacing] = useState(null); // { day, period }
  const [adding, setAdding] = useState(false); // the Add a meeting dialog

  const nameOf = (id) => instructors.find((i) => i._id === id)?.name ?? '';
  const labelOf = (row) => `${row.type} ${row.groupNumber}${row.type !== 'Lecture' && severalMajors ? ` · ${majorOf(row, majors)}` : ''}`;
  const clashesOf = (row) => slotClashes(row, rows, termSlots, { instructorOf, nameOf, labelOf });
  const visible = (row) =>
    !severalMajors || !filter || (filter === 'lectures' ? row.type === 'Lecture' : row.type === 'Lecture' || majorOf(row, majors) === filter);
  const placed = (row) => Boolean(row.day && row.period);
  const complete = (row) => placed(row) && row.room.trim() && instructorOf(row);

  const lectureGroups = [...new Set(rows.map(lectureGroupOf))].filter(Boolean).sort((a, b) => a - b);
  const lg = lectureGroups.includes(focusLg) ? focusLg : lectureGroups[0];
  const selected = rows.find((r) => r.key === selectedKey) ?? null;
  // One lecture group and one tutorial group open at a time: opening one folds the others of its kind
  const toggle = (key, isOpen) =>
    setOpen((s) => {
      const kind = key.slice(0, 2); // 'lg' or 'tg'
      const next = new Set(isOpen ? [...s].filter((k) => !k.startsWith(kind)) : s);
      if (isOpen) next.add(key);
      else next.delete(key);
      return next;
    });
  const pick = (row) => {
    if (row.key === selectedKey) {
      setSelectedKey(null);
      setEditingKey(null);
      return;
    }
    setSelectedKey(row.key);
    setEditingKey(row.key);
    setFocusLg(lectureGroupOf(row));
    if (row.type !== 'Lecture') setFocusGroup(String(row.groupNumber));
  };

  // "Tutorial 3 · meeting 2 of 2" when a group meets more than once a week
  const meetingLabel = (row) => {
    const same = rows.filter((r) => r.type === row.type && String(r.groupNumber) === String(row.groupNumber) && lectureGroupOf(r) === lectureGroupOf(row));
    return same.length > 1 ? `${row.type} ${row.groupNumber} · ${same.indexOf(row) + 1} of ${same.length}` : `${row.type} ${row.groupNumber}`;
  };
  const statusText = (row) =>
    !placed(row)
      ? 'Not placed yet'
      : `${timeText(row.day, row.period)} · ${row.room.trim() || 'no room yet'} · ${nameOf(instructorOf(row)) || 'no instructor yet'}`;

  const Meeting = (row) => (
    <button
      key={row.key}
      type="button"
      className={`planner-meeting${row.key === selectedKey ? ' is-selected' : ''}${complete(row) ? ' is-done' : ''}`}
      aria-pressed={row.key === selectedKey}
      onClick={() => pick(row)}
    >
      <span className="planner-meeting-head">
        <span>{meetingLabel(row)}</span>
        <span className="tabular text-secondary">{row.maxCapacity} seats</span>
      </span>
      <span className="planner-meeting-status">
        {complete(row) && '✓ '}
        {statusText(row)}
      </span>
    </button>
  );

  // The week of the open lecture group: every group's classes, one box each
  const inWeek = rows.filter((r) => lectureGroupOf(r) === lg && visible(r) && placed(r));
  const order = { Lecture: 0, Tutorial: 1, Lab: 2 };

  return (
    <div className="planner">
      <div className="planner-work">
        <div className="planner-tray" aria-label="Meetings by lecture group">
          {lectureGroups.length === 0 && <p className="text-footnote text-secondary">No meetings yet. Start with Quick setup above.</p>}
          {lectureGroups.map((n) => {
            const lectures = rows.filter((r) => r.type === 'Lecture' && lectureGroupOf(r) === n);
            const sections = rows.filter((r) => r.type !== 'Lecture' && lectureGroupOf(r) === n && visible(r));
            const groupNumbers = [...new Set(sections.map((r) => String(r.groupNumber)))].sort((a, b) => Number(a) - Number(b));
            const all = [...lectures, ...sections];
            const done = all.filter(complete).length;
            return (
              <details
                key={n}
                className="planner-lg"
                open={open.has(`lg${n}`)}
                onToggle={(e) => {
                  toggle(`lg${n}`, e.currentTarget.open);
                  if (e.currentTarget.open) setFocusLg(n);
                }}
              >
                <summary>
                  Lecture group {n}
                  <span className={`planner-count tabular${done === all.length ? ' is-done' : ''}`}>
                    {done}/{all.length}
                  </span>
                </summary>
                <div className="planner-lg-body">
                  {lectures.map(Meeting)}
                  {groupNumbers.map((g) => {
                    const mine = sections.filter((r) => String(r.groupNumber) === g);
                    const gdone = mine.filter(complete).length;
                    const key = `tg${n}-${g}`;
                    return (
                      <details
                        key={key}
                        className={`planner-tg${lg === n && focusGroup === g ? ' is-focus' : ''}`}
                        open={open.has(key)}
                        onToggle={(e) => {
                          toggle(key, e.currentTarget.open);
                          if (e.currentTarget.open) {
                            setFocusLg(n);
                            setFocusGroup(g);
                          }
                        }}
                      >
                        <summary>
                          Group {g}
                          {severalMajors && <span className="planner-major">{majorOf(mine[0], majors)}</span>}
                          <span className={`planner-count tabular${gdone === mine.length ? ' is-done' : ''}`}>
                            {gdone}/{mine.length}
                          </span>
                        </summary>
                        <div className="planner-tg-body">{mine.map(Meeting)}</div>
                      </details>
                    );
                  })}
                </div>
              </details>
            );
          })}
          {canAdd && (
            <Button size="sm" icon="plus" onClick={() => setAdding(true)} className="planner-add-meeting">
              Add a meeting
            </Button>
          )}
        </div>

        <div className="planner-week">
          <p className="text-footnote text-secondary">
            {lg
              ? `Lecture group ${lg}: every group's classes${focusGroup ? `; Group ${focusGroup} stands out` : ''}. Click “+ Place a meeting” at a time to put a meeting there; click a class to edit it (click it again to let go).`
              : 'The week fills in as meetings are placed.'}
          </p>
          <div className="week-scroll" role="group" aria-label={`Week of lecture group ${lg ?? ''}`}>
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
                      const here = inWeek
                        .filter((r) => r.day === day.key && String(r.period) === String(p.number))
                        .sort((a, b) => order[a.type] - order[b.type] || Number(a.groupNumber) - Number(b.groupNumber));
                      return (
                        <td key={p.number}>
                          <div className="planner-cell">
                            {here.map((r) => {
                              const mine = r.type === 'Lecture' || String(r.groupNumber) === focusGroup;
                              const clash = clashesOf(r).length > 0;
                              // the same card as every other schedule (WeeklySchedule): tinted by type, the
                              // course code, then type, group and room, then the instructor
                              return (
                                <div
                                  key={r.key}
                                  role="button"
                                  tabIndex={0}
                                  aria-pressed={r.key === selectedKey}
                                  className={`week-slot week-slot-${r.type.toLowerCase()} is-clickable${r.key === selectedKey ? ' is-selected' : ''}${mine ? '' : ' planner-other'}${clash ? ' planner-clash' : ''}`}
                                  onClick={() => pick(r)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      pick(r);
                                    }
                                  }}
                                  title={clash ? clashesOf(r).join('\n') : undefined}
                                >
                                  <span className="week-slot-code">{course?.code ?? 'This course'}</span>
                                  <span className="week-slot-meta">
                                    {labelOf(r)}
                                    {r.room.trim() ? ` · ${r.room.trim()}` : ' · no room yet'}
                                  </span>
                                  <span className="week-slot-meta">{nameOf(instructorOf(r)) || 'No instructor yet'}</span>
                                </div>
                              );
                            })}
                            {/* An empty time says what it does; a busy one keeps a small + for one more class */}
                            <button
                              type="button"
                              className={`planner-add${here.length ? ' is-compact' : ''}`}
                              onClick={() => setPlacing({ day: day.key, period: String(p.number) })}
                              aria-label={`Place a meeting on ${day.label} ${p.startTime}`}
                              title={`Place a meeting on ${day.label} ${p.startTime}`}
                            >
                              <span aria-hidden="true" className="planner-add-plus">+</span>
                              {!here.length && <span className="planner-add-text">Place a meeting</span>}
                            </button>
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

        </div>
      </div>

      {/* The picked class, under both the list and the week: one summary line with Edit and Delete;
          the full editor only after Edit */}
      {selected && editingKey !== selected.key ? (
        <div className="planner-picked" aria-label={`Picked: ${labelOf(selected)}`}>
          <span className="planner-picked-text">
            <strong>{meetingLabel(selected)}</strong>
            <span className="text-secondary">{statusText(selected)}</span>
          </span>
          <span className="planner-picked-actions">
            <Button size="sm" variant="secondary" icon="edit" onClick={() => setEditingKey(selected.key)}>
              Edit
            </Button>
            {!isLocked(selected) && (
              <Button
                size="sm"
                variant="plain"
                icon="trash"
                onClick={() => {
                  onRemove(selected.key);
                  setSelectedKey(null);
                }}
              >
                Delete meeting
              </Button>
            )}
          </span>
        </div>
      ) : (
      <SlotEditor
        row={selected}
        label={selected && labelOf(selected)}
        majors={majors}
        severalMajors={severalMajors}
        instructors={instructors}
        instructorOf={instructorOf}
        clashes={selected ? clashesOf(selected) : []}
        locked={selected ? isLocked(selected) : false}
        onChange={(change) => onChange(selected.key, change)}
        onRemove={() => {
          onRemove(selected.key);
          setSelectedKey(null);
          setEditingKey(null);
        }}
        onDone={() => {
          setEditingKey(null);
          setSelectedKey(null);
        }}
      />
      )}

      {/* The dialog has its own form, and this planner sits inside the offering's form: it is rendered
          outside it (a form can't hold a form), and its submit stops here so the offering isn't submitted */}
      {placing &&
        createPortal(
          <div onSubmit={(e) => e.stopPropagation()}>
        <PlaceDialog
          day={placing.day}
          period={placing.period}
          choices={rows.filter((r) => lectureGroupOf(r) === lg && visible(r))}
          preferred={selected && lectureGroupOf(selected) === lg ? selected.key : null}
          lectureGroup={lg}
          labelOf={labelOf}
          instructors={instructors}
          instructorOf={instructorOf}
          clashesFor={(draft) => slotClashes(draft, rows, termSlots, { instructorOf, nameOf, labelOf })}
          onClose={() => setPlacing(null)}
          onPlace={(key, change) => {
            onChange(key, change);
            setSelectedKey(key);
            setPlacing(null);
          }}
        />
          </div>,
          document.body
        )}
      {adding &&
        createPortal(
          <div onSubmit={(e) => e.stopPropagation()}>
            <AddMeetingDialog
              rows={rows}
              majors={addMajors}
              severalMajors={severalMajors}
              lecturesAddable={lecturesAddable}
              course={course}
              defaultMajor={severalMajors && filter && addMajors.includes(filter) ? filter : addMajors[0] ?? ''}
              defaultLectureGroup={lg ?? 1}
              missing={missingMeetings(rows, course, majors)}
              onClose={() => setAdding(false)}
              onAdd={(fields) => {
                const key = onAdd(fields);
                setAdding(false);
                setFocusLg(fields.lectureGroup);
                setOpen((o) => new Set([...o, `lg${fields.lectureGroup}`]));
                if (key) setSelectedKey(key);
              }}
            />
          </div>,
          document.body
        )}
    </div>
  );
}

// Add a meeting: first what is missing in which group (from the course's hours), each a one-click
// choice; or any lecture group, type and group (a new group too). The meeting is then placed on the week.
function AddMeetingDialog({ rows, majors, severalMajors, lecturesAddable, course, defaultMajor, defaultLectureGroup, missing: allMissing, onClose, onAdd }) {
  // Only the meeting types the course has hours for (a course with no lab hours has no Lab meetings)
  const types = SLOT_TYPES.filter((t) => (t === 'Lecture' ? lecturesAddable : !course || (t === 'Tutorial' ? course.tutorialHours : course.labHours) > 0));
  const missing = allMissing.filter((m) => (m.type === 'Lecture' ? lecturesAddable : majors.includes(m.major)));
  const lectureGroups = [...new Set(rows.map(lectureGroupOf))].filter(Boolean).sort((a, b) => a - b);
  const nextLectureGroup = (lectureGroups[lectureGroups.length - 1] ?? 0) + 1;
  const nextGroup = Math.max(0, ...rows.filter((r) => r.type !== 'Lecture').map((r) => Number(r.groupNumber) || 0)) + 1;
  const [lectureGroup, setLectureGroup] = useState(String(lectureGroups.includes(defaultLectureGroup) ? defaultLectureGroup : nextLectureGroup));
  const [type, setType] = useState(types.includes('Tutorial') ? 'Tutorial' : types[0] ?? 'Lecture');
  const [group, setGroup] = useState('new');
  const [major, setMajor] = useState(defaultMajor);

  const lg = Number(lectureGroup);
  const groupsHere = [...new Set(rows.filter((r) => r.type !== 'Lecture' && lectureGroupOf(r) === lg).map((r) => String(r.groupNumber)))]
    .sort((a, b) => Number(a) - Number(b))
    .map((g) => ({ g, major: rows.find((r) => r.type !== 'Lecture' && String(r.groupNumber) === g)?.major || majors[0] }))
    .filter((x) => majors.includes(x.major));
  const chosenGroup = groupsHere.find((x) => x.g === group);
  const fields = {
    type,
    lectureGroup: lg,
    groupNumber: type === 'Lecture' ? lg : chosenGroup ? Number(chosenGroup.g) : nextGroup,
    major: type === 'Lecture' ? '' : chosenGroup ? chosenGroup.major : major,
  };
  const what =
    type === 'Lecture'
      ? `a meeting of Lecture ${lg}`
      : `${type} ${chosenGroup ? chosenGroup.g : `${nextGroup} (a new group)`}${severalMajors ? ` for ${fields.major}` : ''} under lecture group ${lg}`;
  const fill = (m) => {
    setLectureGroup(String(m.lectureGroup));
    setType(m.type);
    setGroup(m.type === 'Lecture' ? 'new' : String(m.groupNumber));
    if (m.major) setMajor(m.major);
  };

  return (
    <Dialog
      open
      title="Add a meeting"
      description="One weekly meeting. Place it on the week afterwards."
      onClose={onClose}
      submitLabel="Add meeting"
      onSubmit={() => onAdd(fields)}
    >
      <div className="stack-sm">
        <div className="planner-missing">
          <p className="field-label">Still missing</p>
          {missing.length === 0 ? (
            <p className="text-footnote text-secondary">Every group has the meetings the course&apos;s weekly hours call for.</p>
          ) : (
            <div className="planner-missing-list">
              {missing.map((m) => (
                <button
                  key={`${m.lectureGroup}-${m.type}-${m.groupNumber}`}
                  type="button"
                  className="planner-missing-item"
                  onClick={() => fill(m)}
                  aria-label={`Fill in: ${m.type} for ${m.type === 'Lecture' ? `lecture group ${m.lectureGroup}` : `group ${m.groupNumber}`}`}
                >
                  <strong>
                    {m.type === 'Lecture' ? `Lecture ${m.lectureGroup}` : `${m.type} · Group ${m.groupNumber}`}
                  </strong>
                  <span className="text-secondary">
                    {m.type === 'Lecture' ? '' : `lecture group ${m.lectureGroup}${severalMajors ? ` · ${m.major}` : ''} · `}
                    {m.missing} more a week
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="form-fields">
          <Field label="Lecture group">
            <Select value={lectureGroup} onChange={(e) => { setLectureGroup(e.target.value); setGroup('new'); }}>
              {lectureGroups.map((n) => (
                <option key={n} value={n}>
                  Lecture group {n}
                </option>
              ))}
              <option value={nextLectureGroup}>New: lecture group {nextLectureGroup}</option>
            </Select>
          </Field>
          <Field label="Type">
            <Select value={type} onChange={(e) => setType(e.target.value)}>
              {types.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </Select>
          </Field>
          {type !== 'Lecture' && (
            <Field label="Group">
              <Select value={group} onChange={(e) => setGroup(e.target.value)}>
                {groupsHere.map((x) => (
                  <option key={x.g} value={x.g}>
                    Group {x.g}
                    {severalMajors ? ` · ${x.major}` : ''}
                  </option>
                ))}
                <option value="new">New group ({nextGroup})</option>
              </Select>
            </Field>
          )}
          {type !== 'Lecture' && severalMajors && !chosenGroup && (
            <Field label="For">
              <Select value={major} onChange={(e) => setMajor(e.target.value)}>
                {majors.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        <Notice tone="info">Adds {what}.</Notice>
      </div>
    </Dialog>
  );
}

// The picked class under the week: every field editable, applied to the form at once, checked live
function SlotEditor({ row, label, majors, severalMajors, instructors, instructorOf, clashes, locked, onChange, onRemove, onDone }) {
  if (!row) {
    return <p className="planner-editor-empty text-footnote text-secondary">Pick a class in the week or in the list to edit it.</p>;
  }
  const lecture = row.type === 'Lecture';
  const placedNow = row.day && row.period;
  const majorText = !lecture && majorOf(row, majors) ? ` · ${majorOf(row, majors)}` : '';
  return (
    <section className="planner-editor" aria-label={`Edit ${label}`}>
      {/* Which meeting, whether it is placed, and whose it is */}
      <div className="planner-editor-head">
        <h3 className="planner-editor-title">
          Editing: {row.type} {row.groupNumber}
          {majorText}
        </h3>
        {!placedNow ? (
          <span className="planner-editor-state">Not placed yet</span>
        ) : clashes.length ? (
          <span className="planner-editor-state is-clash">
            {clashes.length} clash{clashes.length === 1 ? '' : 'es'}
          </span>
        ) : (
          <span className="planner-editor-state is-placed">✓ Placed on {dayLabel(row.day)}</span>
        )}
        <span className="planner-editor-note text-footnote text-secondary">
          {lecture ? 'Every group of this lecture group attends it' : `Under lecture group ${row.lectureGroup}`}
          {locked ? ' · core semester group' : ''}
        </span>
      </div>

      {/* One row: only when, where, who and how many */}
      <div className="planner-editor-row">
        <Field label="Day">
          <Select value={row.day} onChange={(e) => onChange({ day: e.target.value })}>
            <option value="">Not placed</option>
            {DAYS.map((d) => (
              <option key={d.key} value={d.key}>
                {d.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Period & time">
          <Select value={row.period} onChange={(e) => onChange({ period: e.target.value })}>
            <option value="">Not placed</option>
            {PERIODS.map((p) => (
              <option key={p.number} value={p.number}>
                {ORDINALS[p.number - 1]} · {p.startTime} – {p.endTime}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Room">
          <Input value={row.room} onChange={(e) => onChange({ room: e.target.value })} placeholder="e.g. C7.203" />
        </Field>
        <Field label="Instructor">
          <Select value={instructorOf(row)} onChange={(e) => onChange({ instructorId: e.target.value })}>
            <option value="">{instructors.length ? 'Choose…' : 'Assign instructors in step 2 first'}</option>
            {instructors.map((i) => (
              <option key={i._id} value={i._id}>
                {i.name}
              </option>
            ))}
          </Select>
        </Field>
        {/* a plain number box with "seats" after it (no − / + buttons) */}
        <Field label="Seats / capacity">
          <span className="planner-editor-seats">
            <Input
              type="text"
              inputMode="numeric"
              value={row.maxCapacity}
              onChange={(e) => onChange({ maxCapacity: e.target.value.replace(/\D/g, '') })}
            />
            <span className="planner-editor-unit">seats</span>
          </span>
        </Field>
        <div className="planner-editor-actions">
          {!locked && (
            <Button variant="plain" icon="trash" onClick={onRemove}>
              Delete meeting
            </Button>
          )}
          <Button variant="primary" onClick={onDone}>
            Done
          </Button>
        </div>
      </div>

      {/* The clash check, as a strip along the bottom */}
      {!placedNow ? (
        <p className="planner-editor-check">Choose a day and a time to place it on the week.</p>
      ) : clashes.length ? (
        <div className="planner-editor-check is-clash">
          <strong>Clash:</strong>
          <ul>
            {clashes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="planner-editor-check is-ok">✓ No clash with rooms, instructors, or the students of this lecture group.</p>
      )}
    </section>
  );
}

function ClashCheck({ placed, clashes }) {
  if (!placed) return <Notice tone="info">Choose a day and a time to place it on the week.</Notice>;
  if (!clashes.length) return <Notice tone="success">No clash with the rooms, the instructors or the same students.</Notice>;
  return (
    <Notice tone="danger" title="Clash">
      <ul>
        {clashes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
    </Notice>
  );
}

// Clicking an empty time: which meeting goes there, with which instructor, room and seats; checked first
function PlaceDialog({ day, period, choices, preferred, lectureGroup, labelOf, instructors, instructorOf, clashesFor, onClose, onPlace }) {
  const first = preferred ?? (choices.find((r) => !(r.day && r.period)) ?? choices[0])?.key ?? '';
  const [key, setKey] = useState(first);
  const row = choices.find((r) => r.key === key);
  const [instructorId, setInstructorId] = useState(() => (row ? instructorOf(row) : ''));
  const [room, setRoom] = useState(row?.room ?? '');
  const [seats, setSeats] = useState(row?.maxCapacity ?? '');
  const choose = (k) => {
    const r = choices.find((x) => x.key === k);
    setKey(k);
    setInstructorId(r ? instructorOf(r) : '');
    setRoom(r?.room ?? '');
    setSeats(r?.maxCapacity ?? '');
  };
  const draft = row && { ...row, day, period, room, instructorId };
  const clashes = draft ? clashesFor(draft) : [];
  const busy = (id) => row && clashesFor({ ...row, day, period, room: '', instructorId: id }).some((c) => c.includes(' teaches '));

  return (
    <Dialog
      open
      title={`Place a meeting · ${timeText(day, period)}`}
      description={`Lecture group ${lectureGroup}`}
      onClose={onClose}
      submitLabel="Place"
      onSubmit={() => onPlace(key, { day, period, room: room.trim(), instructorId, maxCapacity: String(seats) })}
      submitDisabled={!row || !room.trim() || !instructorId || clashes.length > 0}
    >
      {!choices.length ? (
        <Notice tone="info">Lecture group {lectureGroup} has no meetings yet. Use Quick setup above first.</Notice>
      ) : (
        <div className="stack-sm">
          <Field label="Meeting">
            <Select value={key} onChange={(e) => choose(e.target.value)}>
              {choices.map((r) => (
                <option key={r.key} value={r.key}>
                  {labelOf(r)}
                  {r.day && r.period ? ` (now ${timeText(r.day, r.period)})` : ''}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Instructor">
            <Select value={instructorId} onChange={(e) => setInstructorId(e.target.value)}>
              <option value="">{instructors.length ? 'Choose…' : 'Assign instructors in step 2 first'}</option>
              {instructors.map((i) => (
                <option key={i._id} value={i._id}>
                  {i.name}
                  {busy(i._id) ? ' (busy then)' : ''}
                </option>
              ))}
            </Select>
          </Field>
          <div className="form-fields">
            <Field label="Room">
              <Input value={room} onChange={(e) => setRoom(e.target.value)} placeholder="e.g. C7.203" autoFocus />
            </Field>
            <Field label="Seats">
              <Input type="number" min="0" inputMode="numeric" value={seats} onChange={(e) => setSeats(e.target.value)} />
            </Field>
          </div>
          <ClashCheck placed clashes={clashes} />
        </div>
      )}
    </Dialog>
  );
}
