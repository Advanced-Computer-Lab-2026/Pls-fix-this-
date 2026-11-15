// Req 30: put normal students into a published tutorial group. Their schedule becomes the group's
// timetable (Processed); students already in another group of the term move. Pick the group, then
// the students (filtered to the group's major and semester), and assign.
import { useMemo, useState } from 'react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { TermSelect, useTerms } from '../../components/schedule/TermSelect.jsx';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import { Badge, Button, DataTable, EmptyState, FilterSelect, Notice, Panel, SearchField, StatusBadge, Toolbar, useToast } from '../../components/ui';
import './templates.css';

const OUTCOMES = { assigned: { label: 'Assigned', tone: 'success' }, reassigned: { label: 'Moved', tone: 'accent' }, unchanged: { label: 'Already there', tone: 'neutral' } };

export function AssignStudentsPage() {
  const toast = useToast();
  const [query, setQuery] = useQueryState();
  const { termId } = query;
  const { data: terms } = useTerms();
  const { data: templates } = useLoad(() => (termId ? api.get('/lecture-groups', { termId }) : null), [termId]);
  const published = useMemo(
    () => (templates?.lectureGroups ?? []).flatMap((lg) => lg.tutorialGroups.filter((t) => t.status === 'Published').map((t) => ({ ...t, lg }))),
    [templates]
  );
  const group = published.find((t) => String(t.tutorialGroupId) === query.group);
  const { data: students, loading } = useLoad(
    () =>
      group
        ? api.get('/students', { studentType: 'normal', major: group.lg.major, currentSemester: group.lg.semester, search: query.search, limit: 100 }).then((d) => d.data ?? [])
        : null,
    [group?.tutorialGroupId, query.search]
  );
  const [picked, setPicked] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const toggle = (id) => setPicked((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const allIds = (students ?? []).map((s) => s.id);
  const allPicked = allIds.length > 0 && allIds.every((id) => picked.includes(id));

  async function assign() {
    setSaving(true);
    setError('');
    setResult(null);
    try {
      const r = await api.post('/schedules/assign', { termId, tutorialGroupId: group.tutorialGroupId, studentIds: picked });
      setResult(r);
      setPicked([]);
      toast.success(`${r.students.length} student${r.students.length === 1 ? '' : 's'} in ${r.group}`);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  const columns = [
    {
      key: 'pick',
      header: <input type="checkbox" aria-label="Pick every student" checked={allPicked} onChange={() => setPicked(allPicked ? [] : allIds)} />,
      width: '3rem',
      // The row toggles too: keep this click to the checkbox
      render: (s) => (
        <input type="checkbox" aria-label={`Pick ${s.fullName}`} checked={picked.includes(s.id)} onChange={() => toggle(s.id)} onClick={(e) => e.stopPropagation()} />
      ),
    },
    {
      key: 'student',
      header: 'Student',
      render: (s) => (
        <span className="cell-two">
          <strong>{s.fullName}</strong>
          <span className="tabular">{s.studentId}</span>
        </span>
      ),
    },
    { key: 'status', header: 'Now', render: (s) => <StatusBadge status={s.workflowStatus} /> },
  ];

  return (
    <>
      <PageHeader
        title="Assign students"
        subtitle="Put normal students into a published tutorial group. Their schedule becomes its timetable."
        back={{ to: `/templates${termId ? `?termId=${termId}` : ''}`, label: 'Schedule templates' }}
        actions={
          group && (
            <Button variant="primary" icon="assign" onClick={assign} loading={saving} disabled={!picked.length}>
              {picked.length ? `Assign ${picked.length} to ${group.group}` : 'Pick students'}
            </Button>
          )
        }
      />
      <div className="stack">
        {error && <Notice tone="danger">{error}</Notice>}
        {result && (
          <Notice tone="success" title={`Group ${result.group}`}>
            <span className="inline">
              {result.students.map((s) => (
                <Badge key={s.userId} tone={OUTCOMES[s.outcome]?.tone}>
                  {s.studentId} · {OUTCOMES[s.outcome]?.label ?? s.outcome}
                </Badge>
              ))}
            </span>
          </Notice>
        )}
        <Panel padded={false}>
          <Toolbar>
            <TermSelect terms={terms} />
            <FilterSelect
              label="Published group"
              anyLabel={published.length ? 'Choose a group' : 'No published groups'}
              value={query.group}
              onChange={(v) => {
                setQuery({ group: v });
                setPicked([]);
              }}
              options={published.map((t) => ({ value: t.tutorialGroupId, label: `${t.group} · ${t.lg.major} sem ${t.lg.semester} (${t.studentCount})` }))}
            />
            {group && <SearchField value={query.search ?? ''} onChange={(search) => setQuery({ search })} placeholder="Search students" />}
          </Toolbar>
          {!group ? (
            <EmptyState icon="assign" title="Choose a published group">
              Only published tutorial groups take students. Publish one under Schedule templates.
            </EmptyState>
          ) : (
            <DataTable
              label="Students"
              columns={columns}
              rows={students ?? []}
              rowKey={(s) => s.id}
              loading={loading && !students}
              onRowClick={(s) => toggle(s.id)}
              empty={{ icon: 'students', title: `No normal ${group.lg.major} semester ${group.lg.semester} students` }}
            />
          )}
        </Panel>
        {group && (
          <Panel title={`${group.group} timetable`}>
            <WeeklySchedule slots={[...group.lg.slots, ...group.slots]} />
          </Panel>
        )}
      </div>
    </>
  );
}
