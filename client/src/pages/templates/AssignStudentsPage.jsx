// Req 30: assign normal students to a tutorial group of a schedule template. Each chosen student
// gets a Processed schedule copied from the group and a seat in every slot of it; assigning a
// student who is in another group moves them (the same call). All or nothing: when the server
// refuses one student or one slot (seats, another major, an advising schedule, a draft group),
// nobody is assigned and its message is shown.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { usePagedRows } from '../../hooks/usePagedRows.js';
import { Button, DataTable, Field, NextSteps, Spinner, StatusBadge, useToast } from '../../components/ui';
import { TermPicker } from '../../components/schedule/TermPicker.jsx';
import { GROUP_STATUSES, scopeSearch } from './templateFields.js';
import './templates.css';

const OUTCOMES = {
  assigned: { label: 'Assigned', tone: 'success' },
  reassigned: { label: 'Moved from another group', tone: 'info' },
  unchanged: { label: 'Already in this group', tone: 'neutral' },
};

const OUTCOME_COLUMNS = [
  { key: 'fullName', header: 'Student', nowrap: true },
  { key: 'studentId', header: 'Student ID', nowrap: true, render: (row) => <span className="tabular">{row.studentId}</span> },
  {
    key: 'outcome',
    header: 'Result',
    render: (row) => <StatusBadge status={OUTCOMES[row.outcome]?.label ?? row.outcome} tone={OUTCOMES[row.outcome]?.tone} testId="assign-outcome" />,
  },
];

// Every tutorial group of the term's templates, flat, with what the screen shows about it
function groupsOf(lectureGroups) {
  return lectureGroups.flatMap((lectureGroup) =>
    lectureGroup.tutorialGroups.map((group) => {
      // a student needs a seat in every lecture, tutorial and lab of the group
      const seats = [...lectureGroup.slots, ...group.slots].map((slot) => slot.remainingCapacity).filter((n) => n != null);
      return {
        ...group,
        lectureGroupId: lectureGroup.lectureGroupId,
        major: lectureGroup.major,
        semester: lectureGroup.semester,
        freeSeats: seats.length ? Math.min(...seats) : null,
      };
    })
  );
}

// Team 2's list is paged (100 a page at most): read every page of the group's students
async function loadStudents(major, semester) {
  const rows = [];
  for (let page = 1; ; page += 1) {
    const { data, pagination } = await api.get('/students', { studentType: 'normal', major, currentSemester: semester, page, limit: 100 });
    rows.push(...(data ?? []));
    if (!pagination || page >= pagination.totalPages) return rows;
  }
}

export function AssignStudentsPage() {
  const toast = useToast();
  const [query, setQuery] = useQueryState();
  const { termId, groupId } = query;
  const [groups, setGroups] = useState(null);
  const [students, setStudents] = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const [error, setError] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [result, setResult] = useState(null);
  const requestId = useRef(0);

  const loadGroups = useCallback(
    () =>
      api
        .get('/lecture-groups', { termId })
        .then((data) => setGroups(groupsOf(data.lectureGroups)))
        .catch((err) => {
          setGroups([]);
          setError(err.message);
        }),
    [termId]
  );
  useEffect(() => {
    if (!termId) return; // the term picker puts its default into the URL first
    setGroups(null);
    setError('');
    loadGroups();
  }, [termId, loadGroups]);

  const group = groups?.find((entry) => entry.tutorialGroupId === groupId) ?? null;
  const major = group?.major;
  const semester = group?.semester;
  useEffect(() => {
    setSelected(new Set());
    setResult(null);
    setError('');
    if (!major) {
      setStudents(null);
      return;
    }
    const id = ++requestId.current;
    setStudents(null);
    loadStudents(major, semester)
      .then((rows) => id === requestId.current && setStudents(rows))
      .catch((err) => {
        if (id !== requestId.current) return;
        setStudents([]);
        setError(err.message);
      });
    // the students depend on the group's major and semester; groupId resets the selection
  }, [groupId, major, semester]);

  const toggle = (id) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allSelected = students?.length > 0 && selected.size === students.length;
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(students.map((student) => student.id)));

  async function handleAssign() {
    setAssigning(true);
    setError('');
    setResult(null);
    try {
      const answer = await api.post('/schedules/assign', { termId, tutorialGroupId: groupId, studentIds: [...selected] });
      await loadGroups(); // student count and free seats changed: shown together with the result
      setResult(answer);
      setSelected(new Set());
      toast.success(`${answer.students.length} student${answer.students.length === 1 ? '' : 's'} in ${answer.group}`);
    } catch (err) {
      setError(`${err.message}. Nobody was assigned.`); // all or nothing
      window.scrollTo({ top: 0 });
    } finally {
      setAssigning(false);
    }
  }

  const groupOptions = [
    { value: '', label: groups === null ? 'Loading groups…' : groups.length ? 'Choose a group' : 'No tutorial groups in this term' },
    ...(groups ?? []).map((entry) => ({
      value: entry.tutorialGroupId,
      label: `${entry.major} semester ${entry.semester} · ${entry.group}${entry.status === 'Published' ? '' : ' (draft)'} · ${entry.studentCount} student${entry.studentCount === 1 ? '' : 's'}`,
    })),
  ];

  const columns = [
    {
      key: 'select',
      header: 'Select',
      render: (student) => (
        <input
          type="checkbox"
          checked={selected.has(student.id)}
          onChange={() => toggle(student.id)}
          aria-label={`Select ${student.fullName}`}
          data-testid="assign-select"
          data-email={student.gucEmail}
        />
      ),
    },
    { key: 'fullName', header: 'Full name', nowrap: true },
    { key: 'studentId', header: 'Student ID', nowrap: true, render: (student) => <span className="tabular">{student.studentId}</span> },
    { key: 'gucEmail', header: 'GUC email', nowrap: true },
  ];

  const status = group ? GROUP_STATUSES[group.status] : null;
  // 10 students to a page; the selection and "select all" cover every page
  const { pageRows, pagination } = usePagedRows(students ?? [], query.page);

  return (
    <div className="page" data-testid="assign-page">
      <header className="page-header">
        <div>
          <h1>Assign students</h1>
          <p>Put normal students into a published tutorial group. Each gets the group's timetable as a processed schedule.</p>
        </div>
      </header>

      <div className="templates-tools">
        <TermPicker testId="assign-term" />
        <Field
          as="select"
          label="Tutorial group"
          options={groupOptions}
          value={group ? groupId : ''}
          disabled={!groups?.length}
          onChange={(event) => setQuery({ groupId: event.target.value })}
          testId="assign-group"
        />
      </div>

      {error && (
        <p role="alert" className="notice notice-danger" data-testid="assign-error">
          {error}
        </p>
      )}

      {groups?.length === 0 && !error && (
        <p className="panel empty-state" data-testid="assign-no-groups">
          This term has no tutorial groups yet. <Link to={`/templates?termId=${termId}`}>Build a template</Link> first.
        </p>
      )}

      {groups?.length > 0 && !group && (
        <p className="panel empty-state" data-testid="assign-choose">
          Choose a tutorial group above to see the students you can assign to it.
        </p>
      )}

      {group && (
        <section className="panel stack" data-testid="assign-group-facts">
          <dl className="facts">
            <div className="fact">
              <dt>Group</dt>
              <dd data-testid="assign-fact-group">
                {group.group} <StatusBadge status={status?.label ?? group.status} tone={status?.tone} testId="assign-fact-status" />
              </dd>
            </div>
            <div className="fact">
              <dt>Major and semester</dt>
              <dd data-testid="assign-fact-scope">
                {group.major} semester {group.semester}
              </dd>
            </div>
            <div className="fact">
              <dt>Students assigned</dt>
              <dd className="tabular" data-testid="assign-fact-students">
                {group.studentCount}
              </dd>
            </div>
            <div className="fact">
              <dt>Free seats</dt>
              <dd className="tabular" data-testid="assign-fact-seats">
                {group.freeSeats ?? '—'}
              </dd>
            </div>
          </dl>
          {group.status !== 'Published' && (
            <p className="notice" data-testid="assign-draft-note">
              This group is still a draft.{' '}
              <Link to={`/templates/tutorial-groups/${group.tutorialGroupId}${scopeSearch({ termId, major: group.major, semester: group.semester })}`}>Publish it</Link>{' '}
              before assigning students.
            </p>
          )}
        </section>
      )}

      {result && (
        <NextSteps
          title={`${result.students.length} student${result.students.length === 1 ? '' : 's'} assigned to ${result.group}`}
          onDismiss={() => setResult(null)}
          testId="assign-next"
          steps={[
            { to: `/students?${new URLSearchParams({ studentType: 'normal', workflowStatus: 'Schedule Assigned' })}`, label: 'See them in the students list', hint: 'Open a student to view their new schedule', primary: true },
            { onClick: () => setQuery({ groupId: '' }), label: 'Assign another group', hint: 'Pick the next tutorial group' },
            { to: `/templates?termId=${termId}`, label: 'Back to the templates', hint: 'Build or publish more groups' },
          ]}
        />
      )}

      {result && (
        <section className="panel stack" data-testid="assign-result">
          <h2>Assigned to {result.group}</h2>
          <DataTable columns={OUTCOME_COLUMNS} rows={result.students} rowKey="userId" caption="Assignment results" testId="assign-result" />
        </section>
      )}

      {group && (
        <section className="stack">
          <div className="row template-head">
            <h2>
              Normal students of {group.major} semester {group.semester}
            </h2>
            <Button onClick={handleAssign} loading={assigning} disabled={selected.size === 0} testId="assign-submit">
              {selected.size === 0 ? 'Assign students' : `Assign ${selected.size} student${selected.size === 1 ? '' : 's'}`}
            </Button>
          </div>
          {students?.length > 0 && (
            <label className="assign-all">
              <input type="checkbox" checked={Boolean(allSelected)} onChange={toggleAll} data-testid="assign-select-all" />
              <span>
                Select all {students.length} student{students.length === 1 ? '' : 's'}
              </span>
            </label>
          )}
          {students === null ? (
            <Spinner />
          ) : (
            <DataTable
              columns={columns}
              rows={pageRows}
              rowKey="id"
              pagination={pagination}
              onPageChange={(page) => setQuery({ page })}
              emptyMessage={`No normal students of ${group.major} semester ${group.semester}.`}
              caption="Students that can be assigned"
              testId="assign-students"
            />
          )}
        </section>
      )}
    </div>
  );
}
