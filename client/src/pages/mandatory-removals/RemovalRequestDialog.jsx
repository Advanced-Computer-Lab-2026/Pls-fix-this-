// Req 64: the assigned Advisor asks the Coordinator to remove a course from a student's mandatory
// list, choosing a valid reason and explaining it. The server checks the reason against the
// transcript and shows why when it does not apply.
import { useEffect, useId, useState } from 'react';
import { api } from '../../lib/api.js';
import { ConfirmDialog, Field } from '../../components/ui';
import { REASON_HINTS, REASON_LABELS, isRestrictedPairCourse } from './removalFormat.js';
import './removals.css';

const DETAILS_MIN = 10;
const DETAILS_MAX = 1000;
const EMPTY = { reason: '', pairedCourseCode: '', details: '' };

const REASON_OPTIONS = [
  { value: '', label: 'Choose a reason' },
  ...Object.entries(REASON_LABELS).map(([value, label]) => ({ value, label })),
];

export function RemovalRequestDialog({ open, studentId, course, onClose, onSaved }) {
  const detailsId = useId();
  const [form, setForm] = useState(EMPTY);
  const [pairOptions, setPairOptions] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // A fresh form for every course the dialog opens with
  useEffect(() => {
    if (!open) return;
    setForm(EMPTY);
    setError('');
  }, [open, course?.courseCode]);

  // The CS, Math and Physics courses the student still has to take, for a restricted pair
  useEffect(() => {
    if (!open || form.reason !== 'restricted_pair' || pairOptions) return;
    api
      .get(`/academic-records/${studentId}/history`)
      .then((data) =>
        setPairOptions(
          (data.remainingCourses ?? []).filter((c) => isRestrictedPairCourse(c.courseCode))
        )
      )
      .catch((err) => setError(err.message));
  }, [open, form.reason, pairOptions, studentId]);

  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const details = form.details.trim();
  const needsPair = form.reason === 'restricted_pair';
  const ready = form.reason && details.length >= DETAILS_MIN && (!needsPair || form.pairedCourseCode);

  async function submit() {
    setSaving(true);
    setError('');
    try {
      const body = { studentId, courseCode: course.courseCode, reason: form.reason, details };
      if (needsPair) body.pairedCourseCode = form.pairedCourseCode;
      const data = await api.post('/mandatory-removals', body);
      onSaved(data.removalRequest);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const pairChoices = (pairOptions ?? [])
    .filter((c) => c.courseCode !== course?.courseCode)
    .map((c) => ({ value: c.courseCode, label: `${c.courseCode} ${c.courseName}` }));

  const message = course && (
    <div className="removal-form" data-testid="removal-form">
      <p className="removal-hint">
        Ask the Coordinator to remove <strong>{course.courseCode} {course.courseName}</strong> from this
        student’s mandatory courses.
      </p>
      <Field
        label="Reason"
        as="select"
        value={form.reason}
        onChange={set('reason')}
        options={REASON_OPTIONS}
        hint={REASON_HINTS[form.reason]}
        testId="removal-reason"
      />
      {needsPair && (
        <Field
          label="Cannot be taken in the same term as"
          as="select"
          value={form.pairedCourseCode}
          onChange={set('pairedCourseCode')}
          options={[
            { value: '', label: pairOptions ? 'Choose a course' : 'Loading courses…' },
            ...pairChoices,
          ]}
          hint={pairOptions && pairChoices.length === 0 ? 'The student has no other CS, Math or Physics course to take.' : undefined}
          testId="removal-pair"
        />
      )}
      <div className="field">
        <label htmlFor={detailsId} className="field-label">
          Explanation
        </label>
        <textarea
          id={detailsId}
          className="field-control"
          value={form.details}
          onChange={set('details')}
          maxLength={DETAILS_MAX}
          aria-describedby={`${detailsId}-hint`}
          data-testid="removal-details"
        />
        <p id={`${detailsId}-hint`} className="field-hint">
          At least {DETAILS_MIN} characters ({details.length}/{DETAILS_MAX}).
        </p>
      </div>
      {error && (
        <p role="alert" className="removal-error" data-testid="removal-form-error">
          {error}
        </p>
      )}
    </div>
  );

  return (
    <ConfirmDialog
      open={open}
      title="Request removal of a mandatory course"
      message={message}
      confirmLabel="Send request"
      loading={saving}
      confirmDisabled={!ready}
      onConfirm={submit}
      onCancel={onClose}
      testId="removal-dialog"
    />
  );
}
