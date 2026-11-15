// Reqs 28-29: build or edit one template group by picking slots on a live week.
//   /templates/lecture-groups/new?termId&major&semester      a new lecture group (its lectures)
//   /templates/lecture-groups/:lectureGroupId?termId           edit one
//   /templates/lecture-groups/:id/tutorial-groups/new?termId   a new tutorial group under it
//   /templates/tutorial-groups/:tutorialGroupId?termId         edit one (publish, delete)
// The list on the left is every usable slot (published offerings for the major and semester); slots
// another template already uses are marked. The week on the right shows the result as it is picked.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import {
  Badge, Button, ConfirmDialog, Field, Icon, Input, Notice, Panel, Select, Skeleton, StatusBadge, useToast,
} from '../../components/ui';
import { MAJORS, SEMESTERS } from './TemplatesPage.jsx';
import './templates.css';

const slotLine = (s) => `${s.type} ${s.groupNumber} · ${s.day} ${s.startTime}`;

export function TemplateBuilderPage({ kind }) {
  const { lectureGroupId, tutorialGroupId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [query] = useQueryState();
  const termId = query.termId;
  const editing = kind === 'lecture' ? Boolean(lectureGroupId) : Boolean(tutorialGroupId);

  // The term's templates, to find the group being edited (or the parent lecture group)
  const { data: templates, error: loadError } = useLoad(() => (termId ? api.get('/lecture-groups', { termId }) : null), [termId]);
  const parent = useMemo(() => {
    const groups = templates?.lectureGroups ?? [];
    if (kind === 'lecture') return lectureGroupId ? groups.find((g) => String(g.lectureGroupId) === lectureGroupId) : null;
    if (tutorialGroupId) return groups.find((g) => g.tutorialGroups.some((t) => String(t.tutorialGroupId) === tutorialGroupId));
    return groups.find((g) => String(g.lectureGroupId) === lectureGroupId);
  }, [templates, kind, lectureGroupId, tutorialGroupId]);
  const own = kind === 'tutorial' && tutorialGroupId ? parent?.tutorialGroups.find((t) => String(t.tutorialGroupId) === tutorialGroupId) : null;

  const [major, setMajor] = useState(query.major ?? 'CSEN');
  const [semester, setSemester] = useState(query.semester ?? '1');
  const [number, setNumber] = useState('1');
  const [picked, setPicked] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const scope = parent ? { major: parent.major, semester: parent.semester } : { major, semester: Number(semester) };
  const { data: available } = useLoad(
    () => (termId && scope.major && scope.semester ? api.get('/slots/available', { termId, ...scope }).then((d) => d.slots) : null),
    [termId, scope.major, scope.semester]
  );

  // Start from what the group has now
  useEffect(() => {
    if (kind === 'lecture' && parent) {
      setPicked(parent.slots.map((s) => String(s.slotId)));
      setNumber(String(parent.lectureGroupNum));
    }
    if (kind === 'tutorial' && own) {
      setPicked(own.slots.map((s) => String(s.slotId)));
      setNumber(String(own.tutorialNum));
    }
    if (kind === 'tutorial' && !tutorialGroupId && parent) {
      setNumber(String(Math.max(0, ...parent.tutorialGroups.map((t) => t.tutorialNum)) + 1));
    }
  }, [kind, parent, own, tutorialGroupId]);

  // A lecture group picks lectures; a tutorial group picks tutorials and labs (of its lecture group first)
  const choices = (available ?? [])
    .filter((s) => (kind === 'lecture' ? s.type === 'Lecture' : s.type !== 'Lecture'))
    .filter((s) => kind === 'lecture' || !parent || s.lectureGroup == null || s.lectureGroup === parent.lectureGroupNum);
  const byCourse = choices.reduce((map, s) => map.set(s.courseCode, [...(map.get(s.courseCode) ?? []), s]), new Map());
  const pickedSlots = (available ?? []).filter((s) => picked.includes(String(s.slotId)));
  const week = kind === 'tutorial' && parent ? [...parent.slots, ...pickedSlots] : pickedSlots;
  const toggle = (id) => setPicked((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  async function save() {
    setSaving(true);
    setError('');
    try {
      if (kind === 'lecture' && !editing) {
        await api.post('/lecture-groups', { termId, major, semester: Number(semester), lectureGroupNum: Number(number), slotIds: picked });
      } else if (kind === 'lecture') {
        await api.patch(`/lecture-groups/${lectureGroupId}`, { lectureGroupNum: Number(number), slotIds: picked });
      } else if (!editing) {
        await api.post('/tutorial-groups', { lectureGroupId, tutorialNum: Number(number), slotIds: picked });
      } else {
        await api.patch(`/tutorial-groups/${tutorialGroupId}`, { tutorialNum: Number(number), slotIds: picked });
      }
      toast.success(editing ? 'Template saved' : 'Template created');
      navigate(`/templates?termId=${termId}`);
    } catch (e) {
      setError(e.message);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    setDeleting(true);
    setError('');
    try {
      const path = kind === 'lecture' ? `/lecture-groups/${lectureGroupId}` : `/tutorial-groups/${tutorialGroupId}`;
      await api.del(path);
      toast.success('Template deleted');
      navigate(`/templates?termId=${termId}`);
    } catch (e) {
      setError(e.message);
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  }

  const back = { to: `/templates${termId ? `?termId=${termId}` : ''}`, label: 'Schedule templates' };
  const title =
    kind === 'lecture'
      ? editing
        ? `Lecture group ${parent?.lectureGroupNum ?? ''}`
        : 'New lecture group'
      : editing
        ? own?.group ?? 'Tutorial group'
        : `New tutorial group${parent ? ` under lecture group ${parent.lectureGroupNum}` : ''}`;

  if (!termId || loadError) {
    return (
      <>
        <PageHeader title={title} back={back} />
        <Notice tone="danger">{loadError?.message ?? 'Open this page from Schedule templates, with a term chosen.'}</Notice>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={title}
        subtitle={parent ? `${parent.major} semester ${parent.semester}` : kind === 'lecture' ? 'The lectures one major and semester share.' : ''}
        back={back}
        actions={
          <>
            {own && <StatusBadge status={own.status} />}
            {editing && (
              <Button variant="destructive" icon="trash" onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            )}
            <Button variant="primary" onClick={save} loading={saving} disabled={!picked.length || !number}>
              {editing ? 'Save changes' : 'Create'}
            </Button>
          </>
        }
      />
      <div className="stack">
        {error && <Notice tone="danger" title="Not saved">{error}</Notice>}
        {own?.studentCount > 0 && (
          <Notice tone="info">Changing slots updates the schedules of the {own.studentCount} students in this group.</Notice>
        )}
        <div className="builder">
          <Panel title="Group" padded>
            <div className="stack-sm">
              {kind === 'lecture' && !editing && (
                <div className="form-fields">
                  <Field label="Major">
                    <Select value={major} onChange={(e) => setMajor(e.target.value)}>
                      {MAJORS.map((m) => (
                        <option key={m}>{m}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Semester">
                    <Select value={semester} onChange={(e) => setSemester(e.target.value)}>
                      {SEMESTERS.map((n) => (
                        <option key={n} value={n}>
                          Semester {n}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
              )}
              <Field label={kind === 'lecture' ? 'Lecture group number' : 'Tutorial group number'}>
                <Input type="number" min="1" inputMode="numeric" value={number} onChange={(e) => setNumber(e.target.value)} />
              </Field>
              <p className="text-footnote text-secondary">
                {picked.length} slot{picked.length === 1 ? '' : 's'} picked. {kind === 'lecture' ? 'Pick every lecture meeting.' : 'Pick each course’s tutorials and labs.'}
              </p>
            </div>
          </Panel>

          <Panel title={kind === 'lecture' ? 'Lectures' : 'Tutorials and labs'} padded={false} className="builder-slots">
            {!available ? (
              <div className="panel-body">
                <Skeleton width="70%" />
              </div>
            ) : byCourse.size === 0 ? (
              <p className="panel-body text-callout text-secondary">No published slots for this major and semester.</p>
            ) : (
              [...byCourse].map(([code, slots]) => (
                <section key={code} className="builder-course">
                  <h3 className="text-footnote builder-course-title">{code}</h3>
                  <div className="chip-group">
                    {slots.map((s) => {
                      const on = picked.includes(String(s.slotId));
                      const elsewhere = s.usedBy && !on;
                      return (
                        <label key={s.slotId} className={`chip${on ? ' is-on' : ''}`} title={elsewhere ? `Used by ${s.usedBy}` : `${s.room} · ${s.remainingCapacity} seats left`}>
                          <input type="checkbox" checked={on} onChange={() => toggle(String(s.slotId))} />
                          {on && <Icon name="check" size={14} />}
                          {slotLine(s)}
                          {elsewhere && <Badge>{s.usedBy}</Badge>}
                        </label>
                      );
                    })}
                  </div>
                </section>
              ))
            )}
          </Panel>
        </div>

        <Panel title="Week" description={kind === 'tutorial' ? 'The lecture group’s lectures plus the picked tutorials and labs.' : 'The picked lectures.'}>
          <WeeklySchedule slots={week} emptyText="Pick slots to see the week." />
        </Panel>
      </div>
      <ConfirmDialog
        open={confirmDelete}
        destructive
        title="Delete this template?"
        confirmLabel="Delete"
        loading={deleting}
        onConfirm={remove}
        onCancel={() => setConfirmDelete(false)}
        message="Only possible while no student is assigned to it. The slots and offerings stay."
      />
    </>
  );
}
