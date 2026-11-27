// Req 25 on the Edit offering page: change one weekly meeting, or add one, in a box under the week
// grid (not a dialog). Same rules as SlotDialog: the times offered are the safe ones the server
// lists for that group, room and instructor; it checks again on save.
// The chosen time is held by the page, so clicking a free cell of the grid picks it too:
//   slot: the slot being changed, or null to add one
//   time / onTimeChange: "day|start|end" of the chosen time
//   onOptions(options | null): the safe times (null while asking), for the grid's free cells
//   onSaved(result, 'changed' | 'added'), onCancel
//   onDelete(slot): shows Delete slot for a saved slot (the page asks before deleting)
//   preset: { type, groupNumber, lectureGroup } for a new meeting of a known group (from Adjust)
//   hours: proposed course hours while an update of them waits for its offerings (from Adjust)
import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { Button, ErrorNotice, Field, Input, Notice, Select } from '../../components/ui';
import { SLOT_TYPES, dayLabel, manageGroupsLink, timeText } from './offeringFields.js';

export const timeKey = (t) => `${t.day}|${t.startTime}|${t.endTime}`;
const timeLabel = (t) => `${dayLabel(t.day)} ${timeText(t)}`;

export function SlotEditor({ offering, slot = null, preset = {}, hours, time, onTimeChange, onOptions, onSaved, onCancel, onDelete }) {
  const editing = Boolean(slot);
  const majors = [...new Set(offering.eligibleGroups.map((g) => g.major))];
  const severalMajors = majors.length > 1;
  const [values, setValues] = useState(() =>
    editing
      ? {
          type: slot.type,
          groupNumber: String(slot.groupNumber),
          lectureGroup: String(slot.lectureGroup ?? ''),
          room: slot.room,
          instructorId: slot.instructor?._id ?? '',
          maxCapacity: String(slot.maxCapacity),
          major: slot.major ?? '',
        }
      : {
          type: preset.type ?? 'Lecture',
          groupNumber: String(preset.groupNumber ?? 1),
          // starts at lecture group 1 (or the preset's), never empty
          lectureGroup: String(preset.lectureGroup ?? 1),
          room: '',
          instructorId: offering.instructors.length === 1 ? offering.instructors[0]._id : '',
          maxCapacity: '25',
          major: majors[0] ?? '',
        }
  );
  const [options, setOptions] = useState(null);
  const [optionsError, setOptionsError] = useState('');
  // The server's reason no time can work, e.g. a core course's tutorial group its semester doesn't have
  const [blocked, setBlocked] = useState('');
  const [addGroup, setAddGroup] = useState(null); // { major, semester, newLectureGroup }: where the group is added
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const latest = useRef(0);
  const timeRef = useRef(time); // the time now, for the answer that comes back later
  timeRef.current = time;

  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));
  const isLecture = values.type === 'Lecture';

  // The safe times, asked again whenever what they depend on changes (the room once typing pauses)
  const { type, groupNumber, lectureGroup, room, instructorId, major } = values;
  useEffect(() => {
    const id = ++latest.current;
    setOptions(null);
    onOptions?.(null);
    setOptionsError('');
    setBlocked('');
    setAddGroup(null);
    if (!(Number(groupNumber) >= 1)) return undefined;
    const timer = setTimeout(() => {
      api
        .get(`/course-offerings/${offering._id}/slot-options`, {
          type,
          groupNumber,
          lectureGroup: type === 'Lecture' ? undefined : lectureGroup,
          // which major a tutorial or lab is for (several majors), so a group the semester doesn't
          // have is caught here, before Add slot
          major: type !== 'Lecture' && severalMajors && major ? major : undefined,
          room: room.trim(),
          instructorId,
          ...hours,
        })
        .then((d) => {
          if (id !== latest.current) return;
          setOptions(d.options);
          onOptions?.(d.options);
          setBlocked(d.blocked ?? '');
          setAddGroup(d.addGroup ?? null);
          // a new slot starts at the first safe time (and moves to it if its time stopped being safe)
          const now = timeRef.current;
          if (!editing && d.options.length && !d.options.some((t) => timeKey(t) === now)) onTimeChange(timeKey(d.options[0]));
        })
        .catch((e) => {
          if (id !== latest.current) return;
          setOptions([]);
          onOptions?.([]);
          setOptionsError(e.message);
        });
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offering._id, type, groupNumber, lectureGroup, room, instructorId, major]);

  const current = editing ? { day: slot.day, startTime: slot.startTime, endTime: slot.endTime } : null;
  const safe = (options ?? []).filter((t) => !current || timeKey(t) !== timeKey(current));
  const chosen = safe.find((t) => timeKey(t) === time);

  async function save() {
    setSaving(true);
    setError('');
    const [day, startTime, endTime] = time.split('|');
    try {
      if (editing) {
        const changes = {};
        if (time !== timeKey(slot)) Object.assign(changes, { day, startTime, endTime });
        if (values.room.trim().toUpperCase() !== slot.room) changes.room = values.room.trim();
        if (values.instructorId !== (slot.instructor?._id ?? '')) changes.instructorId = values.instructorId;
        if (Number(values.maxCapacity) !== slot.maxCapacity) changes.maxCapacity = Number(values.maxCapacity);
        if (!isLecture && Number(values.lectureGroup) !== slot.lectureGroup) changes.lectureGroup = Number(values.lectureGroup);
        if (!isLecture && severalMajors && values.major !== (slot.major ?? '')) changes.major = values.major;
        onSaved(await api.patch(`/course-offerings/${offering._id}/slots/${slot._id}`, changes), 'changed');
      } else {
        const body = {
          type: values.type,
          groupNumber: Number(values.groupNumber),
          ...(isLecture ? {} : { lectureGroup: Number(values.lectureGroup) }),
          ...(!isLecture && severalMajors ? { major: values.major } : {}),
          day,
          startTime,
          endTime,
          room: values.room.trim(),
          ...(values.instructorId ? { instructorId: values.instructorId } : {}),
          maxCapacity: Number(values.maxCapacity),
        };
        const proposed = hours ? `?${new URLSearchParams(hours)}` : '';
        onSaved(await api.post(`/course-offerings/${offering._id}/slots${proposed}`, body), 'added');
      }
    } catch (e) {
      setError(e);
    } finally {
      setSaving(false);
    }
  }

  const unchanged =
    editing &&
    time === timeKey(slot) &&
    values.room.trim().toUpperCase() === slot.room &&
    values.instructorId === (slot.instructor?._id ?? '') &&
    Number(values.maxCapacity) === slot.maxCapacity &&
    (isLecture || Number(values.lectureGroup) === slot.lectureGroup) &&
    (isLecture || !severalMajors || values.major === (slot.major ?? ''));
  const incomplete =
    !time || !values.room.trim() || values.maxCapacity === '' || !values.instructorId ||
    (!isLecture && !values.lectureGroup) || (!isLecture && severalMajors && !values.major);

  const timeHint =
    optionsError ||
    (blocked && 'No time is offered for this group: see below.') ||
    (options === null
      ? 'Checking the offering, the students’ other courses and group timetables…'
      : `${safe.length} time${safe.length === 1 ? '' : 's'} without a clash, marked ✓ in the week above. Click one to move it there.`);

  return (
    <section className="slot-editor" aria-label={editing ? `Change ${slot.type} ${slot.groupNumber}` : 'Add a slot'}>
      <div className="slot-editor-head">
        <h3 className="text-headline">{editing ? `${slot.type} ${slot.groupNumber}` : 'New slot'}</h3>
        {editing && (
          <span className="text-footnote text-secondary">
            now {timeLabel(slot)} · {slot.room}
          </span>
        )}
      </div>
      <div className="slot-editor-fields">
        {!editing && (
          <>
            <Field label="Type">
              <Select value={values.type} onChange={set('type')}>
                {SLOT_TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </Select>
            </Field>
            <Field label="Group">
              <Input type="number" min="1" step="1" inputMode="numeric" value={values.groupNumber} onChange={set('groupNumber')} />
            </Field>
          </>
        )}
        {!isLecture && (
          <Field label="Lecture group" hint="The lecture its students attend.">
            <Input type="number" min="1" step="1" inputMode="numeric" value={values.lectureGroup} onChange={set('lectureGroup')} />
          </Field>
        )}
        {!isLecture && severalMajors && (
          <Field label="For">
            <Select value={values.major} onChange={set('major')}>
              {!values.major && <option value="">Choose…</option>}
              {majors.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Room">
          <Input value={values.room} onChange={set('room')} autoCapitalize="characters" placeholder="C7.203" />
        </Field>
        <Field label="Capacity">
          <Input type="number" min="0" step="1" inputMode="numeric" value={values.maxCapacity} onChange={set('maxCapacity')} />
        </Field>
        <Field label="Instructor">
          <Select value={values.instructorId} onChange={set('instructorId')}>
            <option value="">Choose…</option>
            {offering.instructors.map((i) => (
              <option key={i._id} value={i._id}>
                {i.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="slot-editor-time">
        <Field label="Day and time" hint={timeHint}>
          <Select value={time} onChange={(e) => onTimeChange(e.target.value)} disabled={options === null}>
            {options === null && <option value={time}>Finding safe times…</option>}
            {options !== null && !current && safe.length === 0 && <option value="">No safe time</option>}
            {current && <option value={timeKey(current)}>{timeLabel(current)} (current)</option>}
            {safe.length > 0 && (
              <optgroup label="Safe times">
                {safe.map((t) => (
                  <option key={timeKey(t)} value={timeKey(t)}>
                    {timeLabel(t)}
                    {t.warnings.length ? ' — see note' : ''}
                  </option>
                ))}
              </optgroup>
            )}
          </Select>
        </Field>
      </div>
      {/* What stops this meeting, under the fields: shown as soon as the group number is checked, or
          (anything else) when saving is refused */}
      {blocked && (
        <Notice tone="warning">
          <div className="stack-sm">
            <span>{blocked}</span>
            {addGroup && (
              <span className="slot-editor-goto">
                <Button
                  size="sm"
                  variant="primary"
                  to={
                    `/admin/offerings/add-group?termId=${offering.term?._id ?? offering.term}` +
                    `&major=${addGroup.major}&semester=${addGroup.semester}${addGroup.newLectureGroup ? '&join=new' : ''}`
                  }
                >
                  Go to Manage groups
                </Button>
              </span>
            )}
          </div>
        </Notice>
      )}
      <ErrorNotice error={error} />
      {manageGroupsLink(error, offering, values) && (
        <span className="slot-editor-goto">
          <Button size="sm" variant="primary" to={manageGroupsLink(error, offering, values)}>
            Go to Manage groups
          </Button>
        </span>
      )}
      {chosen?.warnings.length > 0 && <Notice tone="warning">{chosen.warnings.join(' ')}</Notice>}
      <div className="slot-editor-actions">
        {editing && onDelete && (
          <Button variant="destructive" icon="trash" className="slot-editor-delete" onClick={() => onDelete(slot)} disabled={saving}>
            Delete slot
          </Button>
        )}
        <Button variant="secondary" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <Button variant="success" onClick={save} loading={saving} disabled={unchanged || incomplete || Boolean(blocked)}>
          {editing ? 'Save slot' : 'Add slot'}
        </Button>
      </div>
    </section>
  );
}
