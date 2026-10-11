// Req 25: add one weekly meeting to an offering, or change one (day and time, room, instructor,
// capacity, lecture group). The times offered are the safe ones the server lists for that group,
// room and instructor (slot-options): nothing there clashes with the offering, the same students'
// other courses or a group timetable. The server checks everything again on save.
import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { ConfirmDialog, Field } from '../../components/ui';
import { SLOT_TYPES, dayLabel, timeText } from './offeringFields.js';

const TYPE_OPTIONS = SLOT_TYPES.map((type) => ({ value: type, label: type }));
const timeKey = (time) => `${time.day}|${time.startTime}|${time.endTime}`;
const timeLabel = (time) => `${dayLabel(time.day)} ${timeText(time)}`;

// slot: the slot being changed, or null to add one. preset: { type, groupNumber, lectureGroup, major } for
// a new meeting of a known group (from the Adjust screen). hours: the course's proposed hours while
// an update of them is waiting for its offerings (the server then checks against those).
export function SlotDialog({ offering, slot = null, preset = {}, hours, onDone, onCancel }) {
  const editing = Boolean(slot);
  // An offering for several majors shares its lectures; each tutorial and lab section is for one of them
  const majors = [...new Set(offering.eligibleGroups.map((group) => group.major))];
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
          // every slot needs an instructor: the offering's only one is taken as given
          instructorId: offering.instructors.length === 1 ? offering.instructors[0]._id : '',
          maxCapacity: '25',
          major: majors.includes(preset.major) ? preset.major : majors[0] ?? '',
        }
  );
  const [options, setOptions] = useState(null); // safe times, or null while loading
  const [optionsError, setOptionsError] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const requestId = useRef(0);

  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));
  const isLecture = values.type === 'Lecture';

  // Ask for the safe times whenever what they depend on changes (the room once typing pauses)
  const { type, groupNumber, lectureGroup, room, instructorId } = values;
  useEffect(() => {
    const id = ++requestId.current;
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
        .then((data) => {
          if (id !== requestId.current) return;
          setOptions(data.options);
          // A new meeting starts on the first safe time; a change keeps its current time
          setValues((current) => (current.time || !data.options.length ? current : { ...current, time: timeKey(data.options[0]) }));
        })
        .catch((err) => {
          if (id !== requestId.current) return;
          setOptions([]);
          setOptionsError(err.message);
        });
    }, 300);
    return () => clearTimeout(timer);
  }, [offering._id, type, groupNumber, lectureGroup, room, instructorId]);

  const current = editing ? { day: slot.day, startTime: slot.startTime, endTime: slot.endTime } : null;
  const safe = (options ?? []).filter((time) => !current || timeKey(time) !== timeKey(current));
  const chosen = safe.find((time) => timeKey(time) === values.time);

  async function handleSave() {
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
    } catch (err) {
      setError(err.message);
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
    !values.time || values.room.trim() === '' || values.maxCapacity === '' || !values.instructorId || (!isLecture && !values.lectureGroup) ||
    (!isLecture && severalMajors && !values.major);

  return (
    <ConfirmDialog
      open
      title={editing ? `Change ${slot.type} ${slot.groupNumber}` : 'Add a slot'}
      confirmLabel={editing ? 'Save slot' : 'Add slot'}
      loading={saving}
      confirmDisabled={unchanged || incomplete}
      onConfirm={handleSave}
      onCancel={onCancel}
      testId="slot-dialog"
      message={
        <div className="stack slot-dialog">
          {error && (
            <p role="alert" className="notice notice-danger" data-testid="slot-dialog-error">
              {error}
            </p>
          )}

          {!editing && (
            <div className="slot-dialog-pair">
              <Field as="select" label="Type" options={TYPE_OPTIONS} value={values.type} onChange={set('type')} testId="slot-dialog-type" />
              <Field type="number" min="1" step="1" label="Group" value={values.groupNumber} onChange={set('groupNumber')} testId="slot-dialog-group" />
            </div>
          )}
          {!isLecture && (
            <Field
              type="number"
              min="1"
              step="1"
              label="Lecture group"
              hint="The lecture group this group's students attend."
              value={values.lectureGroup}
              onChange={set('lectureGroup')}
              testId="slot-dialog-lectureGroup"
            />
          )}
          {!isLecture && severalMajors && (
            <Field
              as="select"
              label="For"
              hint={`${majors.join(' and ')} share this course's lectures; a tutorial or lab section is for one of them.`}
              options={[...(values.major ? [] : [{ value: '', label: 'Choose…' }]), ...majors.map((major) => ({ value: major, label: major }))]}
              value={values.major}
              onChange={set('major')}
              testId="slot-dialog-major"
            />
          )}

          <div className="field">
            <label className="field-label" htmlFor="slot-dialog-time">
              Day and time
            </label>
            <select
              id="slot-dialog-time"
              className="field-control"
              value={values.time}
              onChange={set('time')}
              disabled={options === null}
              data-testid="slot-dialog-time"
            >
              {options === null && <option value={values.time}>Finding safe times…</option>}
              {options !== null && !current && safe.length === 0 && <option value="">No safe time</option>}
              {current && <option value={timeKey(current)}>{timeLabel(current)} (current)</option>}
              {safe.length > 0 && (
                <optgroup label="Safe times">
                  {safe.map((time) => (
                    <option key={timeKey(time)} value={timeKey(time)}>
                      {timeLabel(time)}
                      {time.warnings.length ? ' (see note)' : ''}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            <p className="field-hint" data-testid="slot-dialog-time-hint">
              {optionsError ||
                (options === null
                  ? 'Checking the offering, the students’ other courses and group timetables.'
                  : `${safe.length} time${safe.length === 1 ? '' : 's'} without a clash for this group, room and instructor.`)}
            </p>
            {chosen?.warnings.map((warning) => (
              <p className="field-hint" key={warning}>
                {warning}
              </p>
            ))}
          </div>

          <div className="slot-dialog-pair">
            <Field label="Room" value={values.room} onChange={set('room')} testId="slot-dialog-room" />
            <Field type="number" min="0" step="1" label="Capacity" value={values.maxCapacity} onChange={set('maxCapacity')} testId="slot-dialog-capacity" />
          </div>
          <Field
            as="select"
            label="Instructor"
            options={[{ value: '', label: 'Choose…' }, ...offering.instructors.map((instructor) => ({ value: instructor._id, label: instructor.name }))]}
            required
            value={values.instructorId}
            onChange={set('instructorId')}
            testId="slot-dialog-instructor"
          />
        </div>
      }
    />
  );
}
