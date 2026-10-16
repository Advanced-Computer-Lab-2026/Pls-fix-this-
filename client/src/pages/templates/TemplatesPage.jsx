// Reqs 28, 29: the standard schedule templates of one term, major and semester. A template is a
// lecture group (the lectures the students share) with the tutorial groups under it (their
// tutorials and labs). Coordinators build, change and remove them; administrators only read.
// A group can be removed while no student is assigned to it; the server refuses it otherwise.
// An administrator sees the templates of every major and semester of the term and narrows them
// by major, semester, lecture group and tutorial group; a coordinator works on one major and semester.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { useSession } from '../../session/SessionContext.jsx';
import { Button, ConfirmDialog, DataTable, Field, NextSteps, Spinner, StatusBadge, useToast } from '../../components/ui';
import { TermPicker } from '../../components/schedule/TermPicker.jsx';
import { GROUP_STATUSES, MAJORS, SEMESTERS, meetingText, scopeSearch } from './templateFields.js';
import './templates.css';

const MAJOR_OPTIONS = MAJORS.map((major) => ({ value: major, label: major }));
const SEMESTER_OPTIONS = SEMESTERS.map((n) => ({ value: String(n), label: `Semester ${n}` }));

const tutorialColumns = (canEdit, search, onRemove) => [
  { key: 'group', header: 'Group', render: (group) => <span className="tabular template-code">{group.group}</span> },
  {
    key: 'status',
    header: 'Status',
    render: (group) => <StatusBadge status={GROUP_STATUSES[group.status]?.label ?? group.status} tone={GROUP_STATUSES[group.status]?.tone} testId="templates-tutorial-status" />,
  },
  { key: 'studentCount', header: 'Students', numeric: true },
  {
    key: 'slots',
    header: 'Tutorials and labs',
    render: (group) => (
      <ul className="template-slots">
        {group.slots.map((slot) => (
          <li key={slot.slotId}>
            <span className="tabular">{slot.courseCode}</span> {slot.type} {slot.groupNumber} · {meetingText(slot)}
          </li>
        ))}
      </ul>
    ),
  },
  ...(canEdit
    ? [
        {
          key: 'actions',
          header: 'Actions',
          render: (group) => (
            <span className="template-actions">
              <Link to={`/templates/tutorial-groups/${group.tutorialGroupId}${search}`} data-testid="templates-tutorial-edit" aria-label={`Edit ${group.group}`}>
                Edit
              </Link>
              <Button
                variant="danger-outline"
                size="sm"
                onClick={() => onRemove(group)}
                disabled={group.studentCount > 0}
                title={group.studentCount > 0 ? 'Students are assigned to this group: move them first' : undefined}
                aria-label={`Remove ${group.group}`}
                testId="templates-tutorial-remove"
              >
                Remove
              </Button>
            </span>
          ),
        },
      ]
    : []),
];

export function TemplatesPage() {
  const navigate = useNavigate();
  const { user } = useSession();
  const canEdit = user.role === 'coordinator';
  // A coordinator builds for one major and semester; an administrator starts with all of them
  const [query, setQuery] = useQueryState(canEdit ? { major: 'CSEN', semester: '1' } : {});
  const [lectureGroups, setLectureGroups] = useState(null);
  const [error, setError] = useState('');
  const requestId = useRef(0);
  const toast = useToast();
  // The group being removed: { kind: 'lecture' | 'tutorial', group }
  const [removing, setRemoving] = useState(null);
  // Ids of lecture and tutorial groups whose removal is waiting on its Undo countdown
  const [hidden, setHidden] = useState(() => new Set());
  // A lecture group just created in the builder: the list offers its next step, a tutorial group
  const location = useLocation();
  const [createdLecture, setCreatedLecture] = useState(location.state?.createdLectureGroup ?? null);

  const { termId, major, semester, lectureGroup: lectureFilter, tutorialGroup: tutorialFilter } = query;
  const load = useCallback(
    ({ quiet = false } = {}) => {
      if (!termId) return undefined; // the term picker puts its default into the URL first
      const id = ++requestId.current;
      if (!quiet) setLectureGroups(null);
      setError('');
      return api
        .get('/lecture-groups', { termId, major, semester })
        .then((data) => id === requestId.current && setLectureGroups(data.lectureGroups))
        .catch((err) => {
          if (id !== requestId.current) return;
          setLectureGroups([]);
          setError(err.message);
        });
    },
    [termId, major, semester]
  );
  useEffect(() => {
    load();
  }, [load]);

  const closeRemove = () => setRemoving(null);

  // Nothing is sent until the Undo countdown ends; the group is hidden meanwhile. The server
  // refuses a group students are assigned to (409), and the toast then shows its message.
  function handleRemove() {
    const { kind, group } = removing;
    const groupId = kind === 'lecture' ? group.lectureGroupId : group.tutorialGroupId;
    const name = kind === 'lecture' ? `lecture group ${group.lectureGroupNum}` : `tutorial group ${group.group}`;
    closeRemove();
    setHidden((set) => new Set(set).add(groupId));
    const unhide = () =>
      setHidden((set) => {
        const next = new Set(set);
        next.delete(groupId);
        return next;
      });
    toast.undoable({
      message: `Removing ${name}`,
      undoneMessage: `${name[0].toUpperCase()}${name.slice(1)} was kept`,
      commit: () => api.del(kind === 'lecture' ? `/lecture-groups/${groupId}` : `/tutorial-groups/${groupId}`),
      onUndo: unhide,
      onError: unhide,
      onDone: async (result) => {
        toast.success(result.message);
        await load({ quiet: true });
        unhide();
      },
    });
  }

  const search = termId && major && semester ? scopeSearch({ termId, major, semester }) : '';

  // Lecture group and tutorial group filters work on what was loaded (the server filters by term,
  // major and semester). Their options are the groups that exist under the filters before them.
  const all = (lectureGroups ?? [])
    .filter((group) => !hidden.has(group.lectureGroupId))
    .map((group) => ({ ...group, tutorialGroups: group.tutorialGroups.filter((tutorial) => !hidden.has(tutorial.tutorialGroupId)) }));
  const lectureNumbers = [...new Set(all.map((group) => group.lectureGroupNum))].sort((a, b) => a - b);
  const byLecture = lectureFilter ? all.filter((group) => String(group.lectureGroupNum) === lectureFilter) : all;
  const tutorialLabels = [...new Set(byLecture.flatMap((group) => group.tutorialGroups.map((tutorial) => tutorial.group)))].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true })
  );
  const shown = byLecture
    .map((group) => (tutorialFilter ? { ...group, tutorialGroups: group.tutorialGroups.filter((tutorial) => tutorial.group === tutorialFilter) } : group))
    .filter((group) => !tutorialFilter || group.tutorialGroups.length > 0);
  const scopeText = [major, semester && `semester ${semester}`].filter(Boolean).join(' ');
  const filtered = Boolean(lectureFilter || tutorialFilter);

  return (
    <div className="page" data-testid="templates-page">
      <header className="page-header">
        <div>
          <h1>Schedule templates</h1>
          <p>
            {canEdit
              ? 'A lecture group and the tutorial groups under it: the timetable students of a major and semester are assigned to.'
              : 'Every timetable students are assigned to in this term, to look through. Coordinators build and change them.'}
          </p>
        </div>
        {canEdit && (
          <Button onClick={() => navigate(`/templates/lecture-groups/new${search}`)} disabled={!termId} testId="templates-new-lecture">
            New lecture group
          </Button>
        )}
      </header>

      <div className="templates-tools">
        <TermPicker testId="templates-term" />
        {/* Changing the major or semester starts the group filters again: their groups are different ones */}
        <Field
          as="select"
          label="Major"
          options={canEdit ? MAJOR_OPTIONS : [{ value: '', label: 'All majors' }, ...MAJOR_OPTIONS]}
          value={major ?? ''}
          onChange={(event) => setQuery({ major: event.target.value, lectureGroup: '', tutorialGroup: '' })}
          testId="templates-major"
        />
        <Field
          as="select"
          label="Semester"
          options={canEdit ? SEMESTER_OPTIONS : [{ value: '', label: 'All semesters' }, ...SEMESTER_OPTIONS]}
          value={semester ?? ''}
          onChange={(event) => setQuery({ semester: event.target.value, lectureGroup: '', tutorialGroup: '' })}
          testId="templates-semester"
        />
        <Field
          as="select"
          label="Lecture group"
          options={[{ value: '', label: 'All lecture groups' }, ...lectureNumbers.map((number) => ({ value: String(number), label: `Lecture group ${number}` }))]}
          value={lectureFilter ?? ''}
          onChange={(event) => setQuery({ lectureGroup: event.target.value, tutorialGroup: '' })}
          testId="templates-lecture-filter"
        />
        <Field
          as="select"
          label="Tutorial group"
          options={[{ value: '', label: 'All tutorial groups' }, ...tutorialLabels.map((label) => ({ value: label, label }))]}
          value={tutorialFilter ?? ''}
          onChange={(event) => setQuery({ tutorialGroup: event.target.value })}
          testId="templates-tutorial-filter"
        />
      </div>

      {createdLecture && canEdit && (
        <NextSteps
          title={`Lecture group ${createdLecture.num} created`}
          onDismiss={() => setCreatedLecture(null)}
          testId="templates-next"
          steps={[
            { to: `/templates/lecture-groups/${createdLecture.id}/tutorial-groups/new${search}`, label: 'Add a tutorial group under it', hint: 'Students are assigned to tutorial groups', primary: true, testId: 'templates-next-tutorial' },
            { to: `/templates/lecture-groups/new${search}`, label: 'Add another lecture group', hint: scopeText },
          ]}
        />
      )}

      {lectureGroups && (
        <p className="muted" data-testid="templates-count">
          {shown.length} lecture group{shown.length === 1 ? '' : 's'}, {shown.reduce((sum, group) => sum + group.tutorialGroups.length, 0)} tutorial group
          {shown.reduce((sum, group) => sum + group.tutorialGroups.length, 0) === 1 ? '' : 's'}
          {filtered ? ` shown of ${all.length} lecture group${all.length === 1 ? '' : 's'}` : ''}
        </p>
      )}

      {error && (
        <p role="alert" className="notice notice-danger" data-testid="templates-error">
          {error}
        </p>
      )}

      {termId && lectureGroups === null && <Spinner />}

      {lectureGroups?.length === 0 && !error && (
        <p className="panel empty-state" data-testid="templates-empty">
          No templates {scopeText ? `for ${scopeText} ` : ''}in this term yet.{canEdit ? ' Start with New lecture group.' : ''}
        </p>
      )}
      {lectureGroups?.length > 0 && shown.length === 0 && (
        <p className="panel empty-state" data-testid="templates-no-match">
          No group matches these filters.
        </p>
      )}

      {shown.map((lectureGroup) => (
        <section className="panel stack" key={lectureGroup.lectureGroupId} data-testid="templates-lecture-group" data-number={lectureGroup.lectureGroupNum}>
          <div className="row template-head">
            <h2>
              Lecture group {lectureGroup.lectureGroupNum}{' '}
              <span className="muted template-scope" data-testid="templates-scope">
                {lectureGroup.major} semester {lectureGroup.semester}
              </span>
            </h2>
            {canEdit && (
              <div className="row">
                <Button variant="secondary" size="sm" onClick={() => navigate(`/templates/lecture-groups/${lectureGroup.lectureGroupId}${search}`)} testId="templates-lecture-edit">
                  Edit lectures
                </Button>
                <Button size="sm" onClick={() => navigate(`/templates/lecture-groups/${lectureGroup.lectureGroupId}/tutorial-groups/new${search}`)} testId="templates-new-tutorial">
                  New tutorial group
                </Button>
                <Button
                  variant="danger-outline"
                  size="sm"
                  onClick={() => setRemoving({ kind: 'lecture', group: lectureGroup })}
                  disabled={lectureGroup.tutorialGroups.some((group) => group.studentCount > 0)}
                  title={lectureGroup.tutorialGroups.some((group) => group.studentCount > 0) ? 'Students are assigned to its tutorial groups: move them first' : undefined}
                  testId="templates-lecture-remove"
                >
                  Remove
                </Button>
              </div>
            )}
          </div>

          <ul className="template-slots" data-testid="templates-lectures">
            {lectureGroup.slots.map((slot) => (
              <li key={slot.slotId} data-testid="templates-lecture">
                <span className="tabular template-code">{slot.courseCode}</span> {slot.courseName} · Lecture {slot.groupNumber} · {meetingText(slot)}
              </li>
            ))}
          </ul>

          <DataTable
            columns={tutorialColumns(canEdit, search, (group) => setRemoving({ kind: 'tutorial', group }))}
            rows={lectureGroup.tutorialGroups}
            rowKey="tutorialGroupId"
            emptyMessage={canEdit ? 'No tutorial groups yet. Students are assigned to a tutorial group, so add one.' : 'No tutorial groups yet.'}
            caption={`Tutorial groups of lecture group ${lectureGroup.lectureGroupNum}`}
            testId="templates-tutorial"
          />
        </section>
      ))}

      <ConfirmDialog
        open={Boolean(removing)}
        title={removing ? (removing.kind === 'lecture' ? `Remove lecture group ${removing.group.lectureGroupNum}?` : `Remove tutorial group ${removing.group.group}?`) : ''}
        tone="danger"
        confirmLabel="Remove group"
        undoable
        onConfirm={handleRemove}
        onCancel={closeRemove}
        testId="templates-remove-dialog"
        message={
          <div className="stack">
            {removing?.kind === 'lecture' && (
              <p>
                The lecture group and the {removing.group.tutorialGroups.length} tutorial group
                {removing.group.tutorialGroups.length === 1 ? '' : 's'} under it are removed from the templates.
              </p>
            )}
            {removing?.kind === 'tutorial' && <p>The group is removed from the templates{removing.group.status === 'Published' ? ', although it is published' : ''}.</p>}
            <p className="muted">The offerings keep their slots; they become free for another group.</p>
          </div>
        }
      />
    </div>
  );
}
