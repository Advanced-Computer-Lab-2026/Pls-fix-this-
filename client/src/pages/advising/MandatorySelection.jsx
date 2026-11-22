// Req 63: select the mandatory courses to include in an advising student's draft. Only the
// mandatory courses (req 61 minus approved removals) with a published offering in the term are
// listed; they go in before any other course and use up the allowed hours. The preview shows what
// the selection leaves; the server checks the same and refuses what does not fit (all or none).
// Opened from the Draft schedule's Courses panel; onAdded tells it to reload the draft.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { Badge, Dialog, Notice, Skeleton, useToast } from '../../components/ui';
import './advising.css';

const REASONS = { failed: 'Failed', unattended: 'Unattended' };

// studentId: university ID; termId: the draft's term; termName: shown in the title
export function MandatorySelectionDialog({ open, studentId, termId, termName, onClose, onAdded }) {
  const toast = useToast();
  const { data: selection, error, setData } = useLoad(
    () => (open ? api.get(`/advising/students/${studentId}/mandatory-selection`, { termId }).then((d) => d.mandatorySelection) : null),
    [open, studentId, termId]
  );
  const [picked, setPicked] = useState({}); // courseCode -> offeringId
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const close = () => {
    setPicked({});
    setSaveError('');
    onClose();
  };

  const courses = selection?.mandatoryCourses ?? [];
  const hours = selection?.hours;
  const editable = selection?.draft.editable;
  const waiting = courses.filter((c) => !c.inDraft);
  const chosen = courses.filter((c) => picked[c.courseCode]);
  const chosenHours = chosen.reduce((sum, c) => sum + c.creditHours, 0);
  const remainingAfter = hours?.limit == null ? null : hours.remaining - chosenHours;
  const overLimit = remainingAfter != null && remainingAfter < 0;

  function toggle(course) {
    setSaveError('');
    setPicked((current) => {
      const next = { ...current };
      if (next[course.courseCode]) delete next[course.courseCode];
      // One offering: chosen for the Advisor; several: the first until another is picked
      else next[course.courseCode] = String(course.offerings[0]?.offeringId ?? '');
      return next;
    });
  }

  async function save() {
    setSaving(true);
    setSaveError('');
    try {
      const body = { termId, courses: chosen.map((c) => ({ courseCode: c.courseCode, offeringId: picked[c.courseCode] })) };
      const data = await api.post(`/advising/students/${studentId}/mandatory-selection`, body);
      setData(data.mandatorySelection);
      toast.success(`${body.courses.length} mandatory ${body.courses.length === 1 ? 'course' : 'courses'} added to the draft`);
      setPicked({});
      onAdded();
      onClose();
    } catch (e) {
      setSaveError(e.message);
    } finally {
      setSaving(false);
    }
  }

  const preview =
    chosen.length === 0
      ? 'Tick the mandatory courses to add.'
      : remainingAfter == null
        ? `${chosenHours} hours selected (no allowance for this semester).`
        : overLimit
          ? `${chosenHours} hours selected, but only ${Math.max(hours.remaining, 0)} remain. Request approved extra hours or a removal first.`
          : `${chosenHours} hours selected · ${remainingAfter} of ${hours.limit} will remain.`;

  return (
    <Dialog
      open={open}
      wide
      title={`Mandatory courses for ${termName}`}
      description="Failed or unattended courses offered this term. They go in before any other course."
      onClose={close}
      submitLabel="Add to draft"
      submitVariant="primary"
      onSubmit={editable && waiting.length ? save : undefined}
      submitting={saving}
      submitDisabled={chosen.length === 0 || overLimit}
      cancelLabel={editable && waiting.length ? 'Cancel' : 'Close'}
    >
      {error ? (
        <Notice tone="danger">{error.message}</Notice>
      ) : !selection ? (
        <Skeleton width="100%" height="6rem" />
      ) : (
        <div className="stack-sm" data-testid="mandatory-selection">
          {selection.otherCourses.length > 0 && waiting.length > 0 && (
            <Notice tone="warning">
              Mandatory courses come first: {selection.otherCourses.join(', ')} {selection.otherCourses.length === 1 ? 'is' : 'are'} already in
              the draft and {selection.otherCourses.length === 1 ? 'uses' : 'use'} some of the allowed hours.
            </Notice>
          )}
          {!editable && <Notice>The schedule is {selection.draft.status}; mandatory courses can only be added while it is a draft.</Notice>}

          {courses.length === 0 ? (
            <p className="text-callout text-secondary">
              No mandatory course has a published offering in this term. A course that isn’t offered can be deferred with a removal
              request from the Mandatory courses tab.
            </p>
          ) : (
            <ul className="selection-list" aria-label="Mandatory courses offered in this term">
              {courses.map((course) => {
                const checked = course.inDraft || Boolean(picked[course.courseCode]);
                return (
                  <li key={course.courseCode} className={`selection-item${checked ? ' is-checked' : ''}${course.inDraft ? ' is-locked' : ''}`}>
                    <label className="selection-main">
                      <input type="checkbox" checked={checked} disabled={course.inDraft || !editable} onChange={() => toggle(course)} />
                      <span className="cell-two">
                        <span>
                          <strong className="tabular">{course.courseCode}</strong> {course.courseName}
                        </span>
                        <span>
                          {course.creditHours} credit hours · {REASONS[course.reason] ?? course.reason}
                        </span>
                      </span>
                    </label>
                    {course.inDraft ? (
                      <Badge tone="success">In the draft</Badge>
                    ) : (
                      picked[course.courseCode] &&
                      course.offerings.length > 1 && (
                        <span className="select">
                          <select
                            className="input"
                            aria-label={`Offering of ${course.courseCode}`}
                            value={picked[course.courseCode]}
                            onChange={(e) => setPicked((current) => ({ ...current, [course.courseCode]: e.target.value }))}
                          >
                            {course.offerings.map((o, i) => (
                              <option key={o.offeringId} value={o.offeringId}>
                                Offering {i + 1}: {o.eligibleGroups.map((g) => `${g.major} ${g.semester}`).join(', ')}
                              </option>
                            ))}
                          </select>
                        </span>
                      )
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {editable && waiting.length > 0 && (
            <p className={`text-footnote ${overLimit ? 'selection-over' : 'text-secondary'}`} data-testid="mandatory-selection-preview">
              {preview}
            </p>
          )}
          {saveError && <Notice tone="danger">{saveError}</Notice>}
        </div>
      )}
    </Dialog>
  );
}
