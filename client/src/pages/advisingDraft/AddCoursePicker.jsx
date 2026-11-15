// Req 71: the Add-course picker. Lists the courses the student may take this term (Team 3, req 70),
// in Team 3's order, with a search. Each row adds the course with the offering for the student's
// major; rows that can't be added say why. Stays open after each add; Done closes it.
import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { Button, Field, Spinner, StatusBadge, useToast } from '../../components/ui';
import { matchesSearch, pickerRow } from './draftRules.js';

const PROGRESSION = {
  earlier: { label: 'Earlier semester', tone: 'info' },
  current: { label: 'Current semester', tone: 'success' },
  noFixedSemester: { label: 'No fixed semester', tone: 'neutral' },
  future: { label: 'Future semester', tone: 'warning' },
};

// student: { id, studentId, major, currentSemester }; draft: { courses, hours };
// onAdded(result) gets the server's { courses, hours } after each add
export function AddCoursePicker({ open, student, termId, termName, draft, onAdded, onClose, testId = 'draft-picker' }) {
  const ref = useRef(null);
  const toast = useToast();
  const [eligible, setEligible] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(null); // course code being added

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // The eligible list, each time the picker opens
  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setEligible(null);
    setError('');
    setSearch('');
    api
      .get(`/eligible-courses/${student.studentId}`, { termId })
      .then((data) => !cancelled && setEligible(data.courses ?? []))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [open, student.studentId, termId]);

  async function add(course, offeringId) {
    setAdding(course.courseCode);
    try {
      const result = await api.post(`/students/${student.id}/draft-schedule/courses`, { termId, offeringId });
      toast.success(`${course.courseCode} added`);
      onAdded(result);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setAdding(null);
    }
  }

  const hours = draft?.hours;
  const context = {
    draftCodes: (draft?.courses ?? []).map((c) => c.courseCode),
    major: student.major,
    semester: student.currentSemester,
    hours,
  };
  const rows = (eligible ?? []).filter((course) => matchesSearch(course, search));
  const usedUp = hours?.limit != null && hours.remaining <= 0;

  return (
    <dialog
      ref={ref}
      className="dialog draft-picker"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      aria-labelledby={`${testId}-title`}
      data-testid={testId}
    >
      <div className="draft-picker-head">
        <h2 id={`${testId}-title`} className="dialog-title">
          Add course · {termName}
        </h2>
        {hours?.limit != null && (
          <span className="muted tabular" data-testid={`${testId}-remaining`}>
            Remaining: {hours.remaining} h
          </span>
        )}
      </div>

      {usedUp && (
        <p className="notice notice-warning" data-testid={`${testId}-used-up`}>
          The allowed hours are used up: no other course can be added without approved extra hours.
        </p>
      )}

      <Field
        label="Search"
        placeholder="Course code or name"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        testId={`${testId}-search`}
      />

      <div className="draft-picker-list">
        {error && (
          <p role="alert" className="notice notice-danger" data-testid={`${testId}-error`}>
            {error}
          </p>
        )}
        {!error && !eligible && <Spinner label="Loading eligible courses" />}
        {eligible && rows.length === 0 && (
          <p className="muted" data-testid={`${testId}-empty`}>
            {eligible.length ? 'No course matches the search.' : 'No other course is eligible this term.'}
          </p>
        )}
        <ul className="draft-picker-rows">
          {rows.map((course) => {
            const row = pickerRow(course, context);
            const progression = PROGRESSION[course.progression];
            return (
              <li key={course.courseCode} className="draft-picker-row" data-testid={`${testId}-row`} data-code={course.courseCode}>
                <div className="draft-picker-course">
                  <strong>{course.courseCode}</strong> {course.courseName}
                  <span className="muted tabular"> · {course.creditHours} h</span>
                  {progression && <StatusBadge status={progression.label} tone={progression.tone} />}
                </div>
                <div className="draft-picker-action">
                  {row.state === 'inDraft' && (
                    <span className="muted" data-testid={`${testId}-in-draft`}>In draft</span>
                  )}
                  {row.state === 'blocked' && (
                    <>
                      <span className="muted draft-picker-reason" data-testid={`${testId}-reason`}>{row.reason}</span>
                      <Button size="sm" variant="secondary" disabled testId={`${testId}-add`}>Add</Button>
                    </>
                  )}
                  {row.state === 'add' && (
                    <Button
                      size="sm"
                      onClick={() => add(course, row.offeringId)}
                      loading={adding === course.courseCode}
                      disabled={Boolean(adding)}
                      testId={`${testId}-add`}
                    >
                      Add
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="dialog-actions">
        <Button variant="secondary" onClick={onClose} testId={`${testId}-done`}>
          Done
        </Button>
      </div>
    </dialog>
  );
}
