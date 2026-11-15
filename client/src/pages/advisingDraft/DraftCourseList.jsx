// Reqs 71, 72: the draft's courses. Each row: code, name, hours, a Mandatory/Elective badge, the slots
// assigned so far, and its actions: Assign slots (Team 3, req 76) and Remove (req 72). Mandatory
// courses can't be removed here: advisors get Request removal (Team 5, req 64) instead.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { Button, ConfirmDialog, StatusBadge, useToast } from '../../components/ui';
import { RemovalRequestDialog } from '../mandatory-removals/RemovalRequestDialog.jsx';
import { courseBadge, slotSummary } from './draftRules.js';

// editable: Draft or Reopened; role: the logged-in user's; onChanged(): reload the draft;
// onAssign(courseCode): open Team 3's slot picker for that course
export function DraftCourseList({ student, termId, courses, editable, role, onChanged, onAssign, testId = 'draft-courses' }) {
  const toast = useToast();
  const [removing, setRemoving] = useState(null); // the course asked about
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(null); // the mandatory course a removal request is for

  async function remove() {
    setBusy(true);
    try {
      const result = await api.del(`/students/${student.id}/draft-schedule/courses/${removing.courseId}`, { termId });
      const released = result.removed?.releasedSlots ?? 0;
      toast.success(`${removing.courseCode} removed${released ? ` · ${released} seat(s) released` : ''}`);
      setRemoving(null);
      onChanged();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!courses.length) {
    return (
      <div className="empty-state" data-testid={`${testId}-empty`}>
        <p><strong>No courses yet.</strong></p>
        {editable && <p className="muted">Start with the student's mandatory courses, then add the others.</p>}
      </div>
    );
  }

  return (
    <>
      <ul className="draft-courses" data-testid={testId}>
        {courses.map((course) => {
          const badge = courseBadge(course);
          return (
            <li key={course.courseId} className="draft-course" data-testid={`${testId}-row`} data-code={course.courseCode}>
              <div className="draft-course-main">
                <div className="draft-course-title">
                  <strong>{course.courseCode}</strong> {course.courseName}
                  <span className="muted tabular"> · {course.creditHours} h</span>
                  {badge && <StatusBadge status={badge.label} tone={badge.tone} testId={`${testId}-badge`} />}
                </div>
                <span
                  className={`draft-course-slots ${course.slots?.length ? '' : 'draft-course-slots-none'}`}
                  data-testid={`${testId}-slots`}
                >
                  {slotSummary(course.slots)}
                </span>
              </div>
              {editable && (
                <div className="draft-course-actions">
                  <Button size="sm" variant="secondary" onClick={() => onAssign(course.courseCode)} testId={`${testId}-assign`}>
                    Assign slots
                  </Button>
                  {!course.mandatory && (
                    <Button size="sm" variant="ghost" onClick={() => setRemoving(course)} testId={`${testId}-remove`}>
                      Remove
                    </Button>
                  )}
                  {course.mandatory && role === 'advisor' && (
                    <Button size="sm" variant="ghost" onClick={() => setAsking(course)} testId={`${testId}-request-removal`}>
                      Request removal
                    </Button>
                  )}
                  {course.mandatory && role !== 'advisor' && (
                    <span className="muted draft-course-note">Mandatory: removed only through a removal request</span>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <ConfirmDialog
        open={Boolean(removing)}
        title={removing ? `Remove ${removing.courseCode} ${removing.courseName}?` : ''}
        message={
          removing?.slots?.length
            ? `Its ${removing.slots.length} assigned slot(s) (${slotSummary(removing.slots)}) will be released and the seats given back.`
            : 'It has no slots assigned yet.'
        }
        confirmLabel="Remove"
        tone="danger"
        loading={busy}
        onConfirm={remove}
        onCancel={() => setRemoving(null)}
        testId={`${testId}-remove-dialog`}
      />

      <RemovalRequestDialog
        open={Boolean(asking)}
        studentId={student.studentId}
        course={asking}
        onClose={() => setAsking(null)}
        onSaved={() => {
          setAsking(null);
          toast.success('Removal request sent to the coordinator');
        }}
      />
    </>
  );
}
