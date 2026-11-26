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
import { useTerms } from '../../components/schedule/TermSelect.jsx';
import {
  Button, ConfirmDialog, Field, Input, Notice, Panel, Select, StatusBadge, useToast,
} from '../../components/ui';
import { MAJORS, SEMESTERS } from './TemplatesPage.jsx';
import { SlotPicker } from './SlotPicker.jsx';
import './templates.css';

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
  // Req 29: a lecture group can move to another term (with major and semester)
  const { data: terms } = useTerms();
  const [targetTermId, setTargetTermId] = useState(termId ?? '');
  const [confirmMove, setConfirmMove] = useState(false);
  const [number, setNumber] = useState('1');
  const [picked, setPicked] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // A lecture group's lectures come from where it will be (its term, major and semester can change);
  // a tutorial group's from its lecture group's
  const editsScope = kind === 'lecture';
  const scope = !editsScope && parent ? { major: parent.major, semester: parent.semester } : { major, semester: Number(semester) };
  const slotsTermId = editsScope ? targetTermId : termId;
  const { data: available } = useLoad(
    () => (slotsTermId && scope.major && scope.semester ? api.get('/slots/available', { termId: slotsTermId, ...scope }).then((d) => d.slots) : null),
    [slotsTermId, scope.major, scope.semester]
  );

  // Start from what the group has now
  useEffect(() => {
    if (kind === 'lecture' && parent) {
      setPicked(parent.slots.map((s) => String(s.slotId)));
      setNumber(String(parent.lectureGroupNum));
      setMajor(parent.major);
      setSemester(String(parent.semester));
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
  const pickedSlots = (available ?? []).filter((s) => picked.includes(String(s.slotId)));
  const week = kind === 'tutorial' && parent ? [...parent.slots, ...pickedSlots] : pickedSlots;
  const toggle = (id) => setPicked((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  // Req 29: moving the lecture group to another term, major or semester
  const termName = (id) => (terms ?? []).find((x) => String(x._id) === String(id))?.name ?? 'this term';
  const moving =
    kind === 'lecture' && editing && parent &&
    (String(targetTermId) !== String(termId) || major !== parent.major || Number(semester) !== parent.semester);
  const studentsInside = kind === 'lecture' && parent ? parent.tutorialGroups.reduce((n, g) => n + g.studentCount, 0) : 0;
  // picked lectures that aren't offered where it moves to: left out of the save
  const offeredIds = new Set(choices.map((s) => String(s.slotId)));
  const notOffered = moving && available ? picked.filter((id) => !offeredIds.has(id)) : [];
  const toSave = moving && available ? picked.filter((id) => offeredIds.has(id)) : picked;
  const from = parent ? `${parent.major} semester ${parent.semester} · ${termName(termId)}` : '';
  const to = `${major} semester ${semester} · ${termName(targetTermId)}`;

  async function save() {
    setSaving(true);
    setError('');
    try {
      if (kind === 'lecture' && !editing) {
        await api.post('/lecture-groups', { termId, major, semester: Number(semester), lectureGroupNum: Number(number), slotIds: picked });
      } else if (kind === 'lecture') {
        await api.patch(`/lecture-groups/${lectureGroupId}`, {
          lectureGroupNum: Number(number),
          slotIds: toSave,
          ...(moving ? { termId: targetTermId, major, semester: Number(semester) } : {}),
        });
      } else if (!editing) {
        await api.post('/tutorial-groups', { lectureGroupId, tutorialNum: Number(number), slotIds: picked });
      } else {
        await api.patch(`/tutorial-groups/${tutorialGroupId}`, { tutorialNum: Number(number), slotIds: picked });
      }
      toast.success(moving ? `Moved to ${to}` : editing ? 'Template saved' : 'Template created');
      navigate(`/templates?termId=${moving ? targetTermId : termId}`, { replace: true });
    } catch (e) {
      setConfirmMove(false);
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
      navigate(`/templates?termId=${termId}`, { replace: true });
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
            <Button variant="success" onClick={moving ? () => setConfirmMove(true) : save} loading={saving} disabled={!toSave.length || !number}>
              {editing ? 'Save changes' : 'Create'}
            </Button>
          </>
        }
      />
      <div className="stack">
        {error && <Notice tone="danger" title="Not saved">{error}</Notice>}
        {kind === 'lecture' && parent?.tutorialGroups.some((t) => t.studentCount > 0) && (
          <Notice tone="info">
            Changing the lectures updates the schedules of the{' '}
            {parent.tutorialGroups.reduce((n, t) => n + t.studentCount, 0)} students in its tutorial groups.
          </Notice>
        )}
        {own?.studentCount > 0 && (
          <Notice tone="info">Changing slots updates the schedules of the {own.studentCount} students in this group.</Notice>
        )}
        <div className="builder">
          <Panel title="Group" padded>
            <div className="stack-sm">
              {kind === 'lecture' && (
                <div className="form-fields">
                  {editing && (
                    <Field label="Term">
                      <Select value={targetTermId} onChange={(e) => setTargetTermId(e.target.value)} disabled={studentsInside > 0}>
                        {(terms ?? []).map((x) => (
                          <option key={x._id} value={x._id}>
                            {x.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}
                  <Field label="Major">
                    <Select value={major} onChange={(e) => setMajor(e.target.value)} disabled={editing && studentsInside > 0}>
                      {MAJORS.map((m) => (
                        <option key={m}>{m}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Semester">
                    <Select value={semester} onChange={(e) => setSemester(e.target.value)} disabled={editing && studentsInside > 0}>
                      {SEMESTERS.map((n) => (
                        <option key={n} value={n}>
                          Semester {n}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
              )}
              {kind === 'lecture' && editing && studentsInside > 0 && (
                <p className="text-footnote text-secondary">
                  {studentsInside} student{studentsInside === 1 ? ' is' : 's are'} in its tutorial groups, so its term, major and semester can’t change.
                  Move them to another group first.
                </p>
              )}
              {moving && (
                <Notice tone="warning" title={`Moving to ${to}`}>
                  Its {parent.tutorialGroups.length} tutorial group{parent.tutorialGroups.length === 1 ? '' : 's'} move with it; each has to fit there.
                  {notOffered.length > 0 &&
                    ` ${notOffered.length} picked lecture${notOffered.length === 1 ? ' isn’t' : 's aren’t'} offered there and will be left out: pick its lectures there.`}
                </Notice>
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
            <SlotPicker slots={available && choices} picked={picked} onToggle={toggle} />
          </Panel>
        </div>

        <Panel title="Week" description={kind === 'tutorial' ? 'The lecture group’s lectures plus the picked tutorials and labs.' : 'The picked lectures.'}>
          <WeeklySchedule slots={week} emptyText="Pick slots to see the week." />
        </Panel>
      </div>
      {/* Req 29: moving changes where the whole template is, so it asks first */}
      <ConfirmDialog
        open={confirmMove}
        title={`Move lecture group ${number} to ${major} semester ${semester}?`}
        confirmLabel="Move"
        loading={saving}
        onConfirm={save}
        onCancel={() => setConfirmMove(false)}
        message={`From ${from} to ${to}. Its ${parent?.tutorialGroups.length ?? 0} tutorial group(s) move with it, and only students of ${major} semester ${semester} in ${termName(targetTermId)} can be assigned to it afterwards.${notOffered.length ? ` ${notOffered.length} lecture(s) not offered there are left out.` : ''}`}
      />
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
