// Req 25: change an offering's instructors and eligible groups. The course, the term, the status
// and the slots are not changed here (the server refuses them): slots have their own actions.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { Button, ConfirmDialog, Field, Spinner } from '../../components/ui';
import { MAJORS, SEMESTERS, newGroupRow } from './offeringFields.js';

const MAJOR_OPTIONS = MAJORS.map((major) => ({ value: major, label: major }));
// just the number: the dialog is narrow and the field is already labelled "Semester"
const SEMESTER_OPTIONS = SEMESTERS.map((n) => ({ value: String(n), label: String(n) }));
const groupsKey = (groups) => groups.map(({ major, semester }) => `${major}-${semester}`).sort().join(',');

export function OfferingEditDialog({ offering, onDone, onCancel }) {
  const [instructors, setInstructors] = useState(null);
  const [instructorIds, setInstructorIds] = useState(offering.instructors.map((instructor) => instructor._id));
  const [groups, setGroups] = useState(offering.eligibleGroups.map((group) => newGroupRow({ major: group.major, semester: String(group.semester) })));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get('/course-offerings/instructors')
      .then((data) => !cancelled && setInstructors(data.instructors))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, []);

  const changes = {};
  if ([...instructorIds].sort().join() !== offering.instructors.map((instructor) => instructor._id).sort().join()) {
    changes.instructorIds = instructorIds;
  }
  if (groupsKey(groups) !== groupsKey(offering.eligibleGroups)) {
    changes.eligibleGroups = groups.map(({ major, semester }) => ({ major, semester: Number(semester) }));
  }

  const toggle = (id) => setInstructorIds((current) => (current.includes(id) ? current.filter((other) => other !== id) : [...current, id]));
  const setGroup = (key, change) => setGroups((current) => current.map((row) => (row.key === key ? { ...row, ...change } : row)));

  async function handleSave() {
    setSaving(true);
    setError('');
    try {
      onDone(await api.patch(`/course-offerings/${offering._id}`, changes), 'saved');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <ConfirmDialog
      open
      title="Instructors and eligible groups"
      confirmLabel="Save"
      loading={saving}
      confirmDisabled={Object.keys(changes).length === 0 || instructorIds.length === 0}
      onConfirm={handleSave}
      onCancel={onCancel}
      testId="offering-edit"
      message={
        <div className="stack">
          {error && (
            <p role="alert" className="notice notice-danger" data-testid="offering-edit-error">
              {error}
            </p>
          )}

          <fieldset className="offering-group">
            <legend>Instructors</legend>
            {instructors === null ? (
              <Spinner />
            ) : (
              instructors.map((instructor) => (
                <label className="offering-check" key={instructor._id}>
                  <input
                    type="checkbox"
                    checked={instructorIds.includes(instructor._id)}
                    onChange={() => toggle(instructor._id)}
                    data-testid="offering-edit-instructor"
                    data-name={instructor.name}
                  />
                  <span>{instructor.name}</span>
                </label>
              ))
            )}
          </fieldset>

          <fieldset className="offering-group">
            <legend>Eligible groups</legend>
            {groups.map((row, index) => (
              <div className="slot-dialog-group" key={row.key}>
                <Field as="select" label="Major" options={MAJOR_OPTIONS} value={row.major} onChange={(event) => setGroup(row.key, { major: event.target.value })} testId={`offering-edit-major-${index}`} />
                <Field as="select" label="Semester" options={SEMESTER_OPTIONS} value={row.semester} onChange={(event) => setGroup(row.key, { semester: event.target.value })} testId={`offering-edit-semester-${index}`} />
                <Button
                  variant="danger-outline"
                  size="sm"
                  onClick={() => setGroups((current) => current.filter((other) => other.key !== row.key))}
                  disabled={groups.length === 1}
                  aria-label={`Remove ${row.major} semester ${row.semester}`}
                  testId={`offering-edit-remove-${index}`}
                >
                  Remove
                </Button>
              </div>
            ))}
            <div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setGroups((current) => [...current, newGroupRow({ major: 'DMET', semester: current[0]?.semester ?? '1' })])}
                testId="offering-edit-add-group"
              >
                Add a group
              </Button>
            </div>
          </fieldset>
        </div>
      }
    />
  );
}
