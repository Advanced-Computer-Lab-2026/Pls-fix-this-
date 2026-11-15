// Req 25: change an offering's instructors and eligible groups. The course, term, status and slots
// are changed elsewhere (slots have their own actions).
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { Button, Dialog, Icon, Notice, Select, Spinner } from '../../components/ui';
import { MAJORS, SEMESTERS, newGroupRow } from './offeringFields.js';

const groupsKey = (groups) => groups.map(({ major, semester }) => `${major}-${semester}`).sort().join(',');

export function OfferingEditDialog({ offering, onDone, onCancel }) {
  const [instructors, setInstructors] = useState(null);
  const [instructorIds, setInstructorIds] = useState(offering.instructors.map((i) => i._id));
  const [groups, setGroups] = useState(offering.eligibleGroups.map((g) => newGroupRow({ major: g.major, semester: String(g.semester) })));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get('/course-offerings/instructors')
      .then((d) => !cancelled && setInstructors(d.instructors))
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, []);

  const changes = {};
  if ([...instructorIds].sort().join() !== offering.instructors.map((i) => i._id).sort().join()) changes.instructorIds = instructorIds;
  if (groupsKey(groups) !== groupsKey(offering.eligibleGroups)) {
    changes.eligibleGroups = groups.map(({ major, semester }) => ({ major, semester: Number(semester) }));
  }

  const toggle = (id) => setInstructorIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const setGroup = (key, change) => setGroups((rows) => rows.map((r) => (r.key === key ? { ...r, ...change } : r)));

  async function save() {
    setSaving(true);
    setError('');
    try {
      onDone(await api.patch(`/course-offerings/${offering._id}`, changes), 'saved');
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title="Instructors and eligible groups"
      onClose={onCancel}
      onSubmit={save}
      submitting={saving}
      submitDisabled={Object.keys(changes).length === 0 || instructorIds.length === 0}
    >
      {error && <Notice tone="danger">{error}</Notice>}
      <fieldset className="stack-sm fieldset-plain">
        <legend className="field-label">Instructors</legend>
        {instructors === null ? (
          <Spinner />
        ) : (
          <div className="chip-group">
            {instructors.map((i) => (
              <label key={i._id} className="chip">
                <input type="checkbox" checked={instructorIds.includes(i._id)} onChange={() => toggle(i._id)} />
                {instructorIds.includes(i._id) && <Icon name="check" size={15} />}
                {i.name}
              </label>
            ))}
          </div>
        )}
      </fieldset>
      <fieldset className="stack-sm fieldset-plain">
        <legend className="field-label">Eligible groups</legend>
        {groups.map((row) => (
          <div key={row.key} className="offering-group-row">
            <Select aria-label="Major" value={row.major} onChange={(e) => setGroup(row.key, { major: e.target.value })}>
              {MAJORS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </Select>
            <Select aria-label="Semester" value={row.semester} onChange={(e) => setGroup(row.key, { semester: e.target.value })}>
              {SEMESTERS.map((n) => (
                <option key={n} value={n}>
                  Semester {n}
                </option>
              ))}
            </Select>
            <Button
              variant="plain"
              iconOnly
              icon="close"
              label={`Remove ${row.major} semester ${row.semester}`}
              onClick={() => setGroups((rows) => rows.filter((r) => r.key !== row.key))}
              disabled={groups.length === 1}
            />
          </div>
        ))}
        <div>
          <Button size="sm" icon="plus" onClick={() => setGroups((rows) => [...rows, newGroupRow({ major: 'DMET', semester: rows[0]?.semester ?? '1' })])}>
            Add a group
          </Button>
        </div>
      </fieldset>
    </Dialog>
  );
}
