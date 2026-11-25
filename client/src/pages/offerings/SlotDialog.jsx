// Req 25: add one weekly meeting to an offering, or change one. The times offered are the safe ones
// the server lists for that group, room and instructor (nothing there clashes); it checks again on save.
//   slot: the slot being changed, or null to add one
//   preset: { type, groupNumber, lectureGroup, major } for a new meeting of a known group (Adjust)
//   hours: proposed course hours while an update of them waits for its offerings
import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { Dialog, ErrorNotice, Field, Input, Notice, Select } from '../../components/ui';
import { SLOT_TYPES, dayLabel, timeText } from './offeringFields.js';

const timeKey = (t) => `${t.day}|${t.startTime}|${t.endTime}`;
const timeLabel = (t) => `${dayLabel(t.day)} ${timeText(t)}`;

export function SlotDialog({ offering, slot = null, preset = {}, hours, onDone, onCancel }) {
  const editing = Boolean(slot);
  const majors = [...new Set(offering.eligibleGroups.map((g) => g.major))];
  const severalMajors = majors.length > 1;
  const [values, setValues] = useState(() =>
    editing
      ? {
          type: slot.type,
          groupNumber: String(slot.groupNumber),
          lectureGroup: String(slot.lectureGroup ?? ''),
          time: timeKey(slot),
          room: slot.room,
          instructorId: slot.instructor?._id ?? '',
          maxCapacity: String(slot.maxCapacity),
          major: slot.major ?? '',
        }
      : {
          type: preset.type ?? 'Lecture',
          groupNumber: String(preset.groupNumber ?? 1),
          lectureGroup: String(preset.lectureGroup ?? ''),
          time: '',
          room: '',
          instructorId: offering.instructors.length === 1 ? offering.instructors[0]._id : '',
          maxCapacity: '25',
          major: majors.includes(preset.major) ? preset.major : majors[0] ?? '',
        }
  );
  const [options, setOptions] = useState(null);
  const [optionsError, setOptionsError] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const latest = useRef(0);

  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));
  const isLecture = values.type === 'Lecture';

  // The safe times, asked again whenever what they depend on changes (the room once typing pauses)
  const { type, groupNumber, lectureGroup, room, instructorId } = values;
  useEffect(() => {
    const id = ++latest.current;
    setOptions(null);
    setOptionsError('');
    if (!(Number(groupNumber) >= 1)) return undefined;
    const timer = setTimeout(() => {
      api
        .get(`/course-offerings/${offering._id}/slot-options`, {
          type,
          groupNumber,
          lectureGroup: type === 'Lecture' ? undefined : lectureGroup,
          room: room.trim(),
          instructorId,
          ...hours,
        })
        .then((d) => {
          if (id !== latest.current) return;
          setOptions(d.options);
          // Keep the chosen time only while it is still safe (or is the slot's current time); otherwise
          // a select showing one time would send another
          setValues((v) => {
            const stillSafe = d.options.some((t) => timeKey(t) === v.time) || (editing && v.time === timeKey(slot));
            if (stillSafe) return v;
            return { ...v, time: d.options.length ? timeKey(d.options[0]) : '' };
          });
        })
        .catch((e) => {
          if (id !== latest.current) return;
          setOptions([]);
          setOptionsError(e.message);
        });
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offering._id, type, groupNumber, lectureGroup, room, instructorId]);

  const current = editing ? { day: slot.day, startTime: slot.startTime, endTime: slot.endTime } : null;
  const safe = (options ?? []).filter((t) => !current || timeKey(t) !== timeKey(current));
  const chosen = safe.find((t) => timeKey(t) === values.time);

  async function save() {
    setSaving(true);
    setError('');
    const [day, startTime, endTime] = values.time.split('|');
    try {
      if (editing) {
        const changes = {};
        if (values.time !== timeKey(slot)) Object.assign(changes, { day, startTime, endTime });
        if (values.room.trim().toUpperCase() !== slot.room) changes.room = values.room.trim();
        if (values.instructorId !== (slot.instructor?._id ?? '')) changes.instructorId = values.instructorId;
        if (Number(values.maxCapacity) !== slot.maxCapacity) changes.maxCapacity = Number(values.maxCapacity);
        if (!isLecture && Number(values.lectureGroup) !== slot.lectureGroup) changes.lectureGroup = Number(values.lectureGroup);
        if (!isLecture && severalMajors && values.major !== (slot.major ?? '')) changes.major = values.major;
        onDone(await api.patch(`/course-offerings/${offering._id}/slots/${slot._id}`, changes), 'changed');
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
        onDone(await api.post(`/course-offerings/${offering._id}/slots${proposed}`, body), 'added');
      }
    } catch (e) {
      setError(e);
    } finally {
      setSaving(false);
    }
  }

  const unchanged =
    editing &&
    values.time === timeKey(slot) &&
    values.room.trim().toUpperCase() === slot.room &&
    values.instructorId === (slot.instructor?._id ?? '') &&
    Number(values.maxCapacity) === slot.maxCapacity &&
    (isLecture || Number(values.lectureGroup) === slot.lectureGroup) &&
    (isLecture || !severalMajors || values.major === (slot.major ?? ''));
  const incomplete =
    !values.time || !values.room.trim() || values.maxCapacity === '' || !values.instructorId ||
    (!isLecture && !values.lectureGroup) || (!isLecture && severalMajors && !values.major);

  const timeHint =
    optionsError ||
    (options === null
      ? 'Checking the offering, the students’ other courses and group timetables…'
      : `${safe.length} time${safe.length === 1 ? '' : 's'} without a clash for this group, room and instructor.`);

  return (
    <Dialog
      open
      title={editing ? `Change ${slot.type} ${slot.groupNumber}` : 'Add a slot'}
      onClose={onCancel}
      submitLabel={editing ? 'Save slot' : 'Add slot'}
      onSubmit={save}
      submitting={saving}
      submitDisabled={unchanged || incomplete}
    >
      <ErrorNotice error={error} />
      {!editing && (
        <div className="form-fields">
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
        </div>
      )}
      {!isLecture && (
        <div className="form-fields">
          <Field label="Lecture group" hint="The lecture this group’s students attend.">
            <Input type="number" min="1" step="1" inputMode="numeric" value={values.lectureGroup} onChange={set('lectureGroup')} />
          </Field>
          {severalMajors && (
            <Field label="For" hint={`${majors.join(' and ')} share the lectures; a section is for one of them.`}>
              <Select value={values.major} onChange={set('major')}>
                {!values.major && <option value="">Choose…</option>}
                {majors.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </Select>
            </Field>
          )}
        </div>
      )}
      <Field label="Day and time" hint={timeHint}>
        <Select value={values.time} onChange={set('time')} disabled={options === null}>
          {options === null && <option value={values.time}>Finding safe times…</option>}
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
      {chosen?.warnings.length > 0 && <Notice tone="warning">{chosen.warnings.join(' ')}</Notice>}
      <div className="form-fields">
        <Field label="Room">
          <Input value={values.room} onChange={set('room')} autoCapitalize="characters" placeholder="C7.203" />
        </Field>
        <Field label="Capacity">
          <Input type="number" min="0" step="1" inputMode="numeric" value={values.maxCapacity} onChange={set('maxCapacity')} />
        </Field>
      </div>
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
    </Dialog>
  );
}
