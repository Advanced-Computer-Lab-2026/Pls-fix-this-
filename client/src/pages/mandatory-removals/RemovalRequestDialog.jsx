// Req 64: the assigned Advisor asks the Coordinator to remove a course from a student's mandatory
// list. The server says which reasons apply to this student and course, and why (the same check a
// submitted request goes through): applicable reasons can be picked, the others are shown greyed
// out with what rules them out, so the Advisor never has to find out by trial and error.
import { useEffect, useId, useState } from 'react';
import { api } from '../../lib/api.js';
import { ConfirmDialog, Field, Spinner, StatusBadge } from '../../components/ui';
import { REASON_LABELS } from './removalFormat.js';
import './removals.css';

const DETAILS_MIN = 10;
const DETAILS_MAX = 1000;
const EMPTY = { reason: '', pairedCourseCode: '', details: '' };

export function RemovalRequestDialog({ open, studentId, course, onClose, onSaved }) {
  const detailsId = useId();
  const groupName = useId();
  const [form, setForm] = useState(EMPTY);
  const [options, setOptions] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // A fresh form, and the reasons that apply, for every course the dialog opens with. Closing it
  // (Cancel, Escape or after sending) clears them, so nothing of one course is shown for the next.
  useEffect(() => {
    if (!open || !course) {
      setOptions(null);
      setLoadError('');
      return;
    }
    let cancelled = false;
    setForm(EMPTY);
    setOptions(null);
    setLoadError('');
    setError('');
    api
      .get(`/mandatory-removals/students/${studentId}/courses/${encodeURIComponent(course.courseCode)}/reasons`)
      .then((data) => {
        if (cancelled) return;
        const loaded = data.removalOptions;
        setOptions(loaded);
        // Only one reason applies: choose it, so the Advisor goes straight to the explanation
        const applicable = loaded.reasons.filter((r) => r.applicable);
        if (applicable.length === 1) setForm((current) => ({ ...current, reason: applicable[0].reason }));
      })
      .catch((err) => !cancelled && setLoadError(err.message));
    return () => {
      cancelled = true;
    };
  }, [open, studentId, course]);

  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const details = form.details.trim();
  const needsPair = form.reason === 'restricted_pair';
  const applicableCount = options?.reasons.filter((r) => r.applicable).length ?? 0;
  const ready =
    form.reason && applicableCount > 0 && details.length >= DETAILS_MIN && (!needsPair || form.pairedCourseCode);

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

  // The page clears `course` when the dialog closes; the reasons may still be loaded for that render
  let body = null;
  if (!course) {
    body = null;
  } else if (loadError) {
    body = (
      <p role="alert" className="removal-error" data-testid="removal-form-error">
        {loadError}
      </p>
    );
  } else if (!options) {
    body = <Spinner label="Checking which reasons apply" />;
  } else {
    body = (
      <>
        <fieldset className="removal-reasons" data-testid="removal-reasons">
          <legend className="field-label">Reason</legend>
          <p
            className={applicableCount ? 'removal-hint' : 'removal-error'}
            role={applicableCount ? undefined : 'alert'}
            data-testid="removal-reasons-summary"
          >
            {applicableCount
              ? `${applicableCount} of ${options.reasons.length} reasons apply to ${course.courseCode} for this student.`
              : `No removal reason applies to ${course.courseCode} for this student, so its removal cannot be requested.`}
          </p>
          {options.reasons.map((option) => {
            const id = `${groupName}-${option.reason}`;
            const selected = form.reason === option.reason;
            return (
              <label
                key={option.reason}
                htmlFor={id}
                className={`removal-reason-option${option.applicable ? '' : ' is-disabled'}${selected ? ' is-selected' : ''}`}
                data-testid={`removal-reason-${option.reason}`}
                data-applicable={option.applicable}
              >
                <input
                  id={id}
                  type="radio"
                  name={groupName}
                  value={option.reason}
                  checked={selected}
                  disabled={!option.applicable}
                  onChange={set('reason')}
                  aria-describedby={`${id}-why`}
                />
                <span className="removal-reason-body">
                  <span className="removal-reason-title">
                    {REASON_LABELS[option.reason]}
                    <StatusBadge
                      status={option.applicable ? 'Applies' : 'Not applicable'}
                      tone={option.applicable ? 'success' : 'neutral'}
                    />
                  </span>
                  <span id={`${id}-why`} className="removal-reason-why">
                    {option.explanation}
                  </span>
                </span>
              </label>
            );
          })}
        </fieldset>

        {needsPair && (
          <Field
            label="Cannot be taken in the same term as"
            as="select"
            value={form.pairedCourseCode}
            onChange={set('pairedCourseCode')}
            options={[
              { value: '', label: 'Choose a course' },
              ...options.pairableCourses.map((c) => ({ value: c.courseCode, label: `${c.courseCode} ${c.courseName}` })),
            ]}
            testId="removal-pair"
          />
        )}

        {applicableCount > 0 && (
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
        )}

        {error && (
          <p role="alert" className="removal-error" data-testid="removal-form-error">
            {error}
          </p>
        )}
      </>
    );
  }

  const message = course && (
    <div className="removal-form" data-testid="removal-form">
      <p className="removal-hint">
        Ask the Coordinator to remove <strong>{course.courseCode} {course.courseName}</strong> from this
        student’s mandatory courses.
      </p>
      {body}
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
