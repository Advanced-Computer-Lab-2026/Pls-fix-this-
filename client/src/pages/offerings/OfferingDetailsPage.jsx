// Reqs 23, 25, 26: one course offering with every field and all of its slots, grouped by lecture,
// tutorial and lab, and the actions on them: change the instructors and eligible groups, add,
// change or delete a slot, delete the offering. The server decides what is allowed; a refusal
// (students still assigned, a clash) is shown where the action was started. Deletes wait a few
// seconds behind an Undo toast before they are sent.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { Button, ConfirmDialog, DataTable, Icon, NextSteps, Spinner, StatusBadge, useToast } from '../../components/ui';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import { OfferingEditDialog } from './OfferingEditDialog.jsx';
import { SlotDialog } from './SlotDialog.jsx';
import { SLOT_TYPES, STATUSES, bySchedule, dayLabel, groupsText, missingText, slotName, termName, timeText } from './offeringFields.js';
import './offerings.css';
import { usePageTitle } from '../../components/layout/PageTitle.jsx';

// severalMajors: the offering is open to more than one major, so each section says which it is for
const slotColumns = (type, onEdit, onDelete, severalMajors) => [
  { key: 'groupNumber', header: 'Group', render: (slot) => `${type} ${slot.groupNumber}` },
  // tutorials and labs belong to a lecture group
  ...(type === 'Lecture' ? [] : [{ key: 'lectureGroup', header: 'Lecture group', render: (slot) => slot.lectureGroup ?? '—' }]),
  ...(type === 'Lecture' || !severalMajors ? [] : [{ key: 'major', header: 'For', render: (slot) => slot.major ?? 'Either major' }]),
  { key: 'day', header: 'Day', render: (slot) => dayLabel(slot.day) },
  { key: 'time', header: 'Time', render: (slot) => <span className="tabular">{timeText(slot)}</span> },
  { key: 'room', header: 'Room' },
  { key: 'instructor', header: 'Instructor', render: (slot) => slot.instructor?.name ?? '—' },
  { key: 'maxCapacity', header: 'Capacity', numeric: true },
  { key: 'assignedCount', header: 'Assigned', numeric: true },
  { key: 'remainingCapacity', header: 'Remaining', numeric: true },
  {
    key: 'actions',
    header: 'Actions',
    render: (slot) => (
      <span className="offering-actions">
        <Button variant="secondary" size="sm" onClick={() => onEdit(slot)} aria-label={`Change ${slotName(slot)}`} testId="slot-edit">
          Change
        </Button>
        <Button variant="danger-outline" size="sm" onClick={() => onDelete(slot)} aria-label={`Delete ${slotName(slot)}`} testId="slot-delete">
          Delete
        </Button>
      </span>
    ),
  },
];

export function OfferingDetailsPage() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const [offering, setOffering] = useState(null);
  usePageTitle(offering?.course.code);
  const [error, setError] = useState(null);
  const [warnings, setWarnings] = useState(location.state?.warnings ?? []);
  // What just happened here, so the page can say what usually comes next:
  // 'created' (arrived from the form), then 'published' once it is published from this page
  const [justDone, setJustDone] = useState(location.state?.created ? 'created' : null);
  // Which action is open: { kind: 'edit' | 'slot' | 'delete-slot' | 'delete', slot? }
  const [dialog, setDialog] = useState(null);
  const [publishing, setPublishing] = useState(false);
  const [statusError, setStatusError] = useState('');
  // Slots whose delete is waiting on its Undo countdown, hidden meanwhile
  const [hiddenSlots, setHiddenSlots] = useState(() => new Set());
  const [deletingOffering, setDeletingOffering] = useState(false);
  // A delete that finishes after the user left the page must not pull them back to the list
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(
    () =>
      api
        .get(`/course-offerings/${id}`)
        .then((data) => setOffering(data.offering))
        .catch(setError),
    [id]
  );
  useEffect(() => {
    setOffering(null);
    setError(null);
    load();
  }, [load]);

  // The other courses of the study group that have fewer tutorial or lab groups than this one
  // (after a group was added here): offered as one step, never required
  const [gaps, setGaps] = useState([]);
  useEffect(() => {
    if (!offering) return undefined;
    let cancelled = false;
    api
      .get(`/course-offerings/${offering._id}/missing-groups`)
      .then((data) => !cancelled && setGaps(data.offerings))
      .catch(() => !cancelled && setGaps([]));
    return () => {
      cancelled = true;
    };
  }, [offering]);

  const close = () => setDialog(null);

  // Add / change a slot, or change the offering: the server answers the whole offering again
  function handleSaved(result, what) {
    setOffering(result.offering);
    setWarnings(result.warnings ?? []);
    toast.success(what === 'added' ? 'Slot added' : what === 'changed' ? 'Slot changed' : 'Offering saved');
    close();
  }

  // Req 27: publish, or take back to draft. The server refuses an offering without slots (400)
  // and unpublishing while a schedule still uses it (409); its message is shown under the header
  async function handleStatus() {
    const next = offering.status === 'published' ? 'draft' : 'published';
    setPublishing(true);
    setStatusError('');
    try {
      await api.patch(`/offerings/${id}/status`, { status: next });
      toast.success(next === 'published' ? 'Offering published' : 'Offering is a draft again');
      setJustDone(next === 'published' ? 'published' : null);
      await load();
    } catch (err) {
      setStatusError(err.message);
    } finally {
      setPublishing(false);
    }
  }

  function handleDeleteSlot() {
    const { slot } = dialog;
    close();
    setHiddenSlots((set) => new Set(set).add(slot._id));
    const unhide = () =>
      setHiddenSlots((set) => {
        const next = new Set(set);
        next.delete(slot._id);
        return next;
      });
    toast.undoable({
      message: `Deleting ${slotName(slot)}`,
      undoneMessage: `${slotName(slot)} was kept`,
      commit: () => api.del(`/course-offerings/${id}/slots/${slot._id}`),
      onUndo: unhide,
      onError: unhide, // e.g. 409: students are still assigned; the toast says so
      onDone: async (result) => {
        toast.success(result.message);
        setWarnings(result.warnings ?? []);
        await load();
        unhide();
      },
    });
  }

  function handleDeleteOffering() {
    const termId = offering.term._id;
    close();
    setDeletingOffering(true);
    toast.undoable({
      message: `Deleting the ${offering.course.code} offering`,
      undoneMessage: `The ${offering.course.code} offering was kept`,
      commit: () => api.del(`/course-offerings/${id}`),
      onUndo: () => setDeletingOffering(false),
      onError: () => setDeletingOffering(false),
      onDone: (result) => {
        toast.success(result.message);
        if (mounted.current) navigate(`/admin/offerings?termId=${termId}`);
      },
    });
  }

  // Back to the list of the offering's own term (or exactly where the user came from)
  const backTo = `/admin/offerings${location.state?.fromList ?? (offering ? `?termId=${offering.term._id}` : '')}`;
  const back = (
    <Link to={backTo} className="offering-back" data-testid="offering-back">
      <Icon name="chevronLeft" size={16} /> Course offerings
    </Link>
  );

  if (error) {
    return (
      <div className="page" data-testid="offering-page">
        {back}
        <p className="notice notice-danger" data-testid="offering-error">
          {error.message}
        </p>
      </div>
    );
  }
  if (!offering) return <Spinner fullPage />;

  const { course } = offering;
  const status = STATUSES[offering.status];
  const facts = [
    { key: 'course', label: 'Course', value: `${course.code} ${course.name}` },
    { key: 'creditHours', label: 'Credit hours', value: course.creditHours },
    { key: 'term', label: 'Term', value: termName(offering.term) },
    { key: 'eligibleGroups', label: 'Eligible groups', value: groupsText(offering.eligibleGroups) },
    { key: 'instructors', label: 'Instructors', value: offering.instructors.map((instructor) => instructor.name).join(', ') || '—' },
  ];
  const visibleSlots = offering.slots.filter((slot) => !hiddenSlots.has(slot._id));
  const gridSlots = visibleSlots.map((slot) => ({ ...slot, slotId: slot._id, courseCode: course.code, courseName: '' }));
  const onEdit = (slot) => setDialog({ kind: 'slot', slot });
  const onDelete = (slot) => setDialog({ kind: 'delete-slot', slot });

  return (
    <div className="page" data-testid="offering-page">
      {back}
      <header className="page-header">
        <div>
          <h1>
            <span className="tabular">{course.code}</span> {course.name}
          </h1>
          <p>
            {termName(offering.term)} <StatusBadge status={status?.label ?? offering.status} tone={status?.tone} testId="offering-status" />
          </p>
        </div>
        <div className="row">
          <Button variant={offering.status === 'published' ? 'secondary' : 'primary'} onClick={handleStatus} loading={publishing} testId="offering-publish">
            {offering.status === 'published' ? 'Unpublish' : 'Publish'}
          </Button>
          <Button variant="secondary" onClick={() => navigate(`/admin/offerings/${id}/adjust`)} testId="offering-adjust">
            Check against course hours
          </Button>
          <Button variant="secondary" onClick={() => setDialog({ kind: 'edit' })} testId="offering-edit-open">
            Edit
          </Button>
          <Button variant="danger" onClick={() => setDialog({ kind: 'delete' })} disabled={deletingOffering} testId="offering-delete">
            <Icon name="trash" size={16} />
            {deletingOffering ? 'Deleting…' : 'Delete'}
          </Button>
        </div>
      </header>

      {deletingOffering && (
        <p className="notice notice-danger" role="status" data-testid="offering-delete-pending">
          This offering will be deleted in a few seconds. Press Undo in the corner to keep it.
        </p>
      )}

      {justDone === 'created' && offering.status !== 'published' && (
        <NextSteps
          title={`${course.code} offering created as a draft`}
          onDismiss={() => setJustDone(null)}
          testId="offering-next"
          steps={[
            { onClick: handleStatus, disabled: publishing, label: 'Publish it', hint: 'Students and coordinators can only use published offerings', primary: true, testId: 'offering-next-publish' },
            { to: `/admin/offerings/new?termId=${offering.term._id}`, label: 'Add another offering', hint: `Also in ${termName(offering.term)}` },
            { to: backTo, label: 'Back to the offerings', hint: 'The whole term at a glance' },
          ]}
        />
      )}
      {justDone === 'published' && (
        <NextSteps
          title={`${course.code} is published`}
          onDismiss={() => setJustDone(null)}
          testId="offering-next-published"
          steps={[
            { to: `/templates?termId=${offering.term._id}`, label: 'See the schedule templates', hint: 'Coordinators build them from published offerings', primary: true },
            { to: `/admin/offerings/new?termId=${offering.term._id}`, label: 'Add another offering', hint: `Also in ${termName(offering.term)}` },
            { to: backTo, label: 'Back to the offerings', hint: 'Publish the remaining drafts from there' },
          ]}
        />
      )}

      {statusError && (
        <p role="alert" className="notice notice-danger" data-testid="offering-publish-error">
          {statusError}
        </p>
      )}

      {warnings.length > 0 && (
        <div className="notice offering-warnings" data-testid="offering-warnings">
          <p>Saved. Worth checking:</p>
          <ul>
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      )}

      {gaps.length > 0 && (
        <div className="notice offering-gaps" data-testid="offering-gaps">
          <p>
            {gaps.length === 1 ? 'Another course' : `${gaps.length} other courses`} of this study group {gaps.length === 1 ? 'has' : 'have'} fewer
            groups than {course.code}: {gaps.map((other) => `${other.course.code} lacks ${missingText(other.missing)}`).join('; ')}.
          </p>
          <Button size="sm" onClick={() => navigate(`/admin/offerings/${id}/groups`)} testId="offering-gaps-add">
            Add them to the other courses
          </Button>
        </div>
      )}

      <section className="panel stack">
        <dl className="facts">
          {facts.map((fact) => (
            <div className="fact" key={fact.key}>
              <dt>{fact.label}</dt>
              <dd data-testid={`offering-${fact.key}`}>{fact.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="row offering-slots-head">
        <h2>Slots</h2>
        <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: 'slot', slot: null })} testId="slot-add-open">
          Add a slot
        </Button>
      </div>

      {SLOT_TYPES.map((type) => {
        const slots = visibleSlots.filter((slot) => slot.type === type).sort(bySchedule);
        if (slots.length === 0) return null;
        return (
          <section className="stack" key={type} data-testid={`offering-slots-${type}`}>
            <h3>
              {type} slots <span className="muted">({slots.length})</span>
            </h3>
            <DataTable columns={slotColumns(type, onEdit, onDelete, new Set(offering.eligibleGroups.map((group) => group.major)).size > 1)} rows={slots} rowKey="_id" caption={`${type} slots`} testId={`offering-${type.toLowerCase()}`} />
          </section>
        );
      })}

      <section className="panel stack">
        <h2>Week</h2>
        <WeeklySchedule slots={gridSlots} testId="offering-week" />
      </section>

      {dialog?.kind === 'edit' && <OfferingEditDialog offering={offering} onDone={handleSaved} onCancel={close} />}
      {dialog?.kind === 'slot' && <SlotDialog offering={offering} slot={dialog.slot} onDone={handleSaved} onCancel={close} />}

      <ConfirmDialog
        open={dialog?.kind === 'delete-slot'}
        title={dialog?.slot ? `Delete ${slotName(dialog.slot)}?` : ''}
        tone="danger"
        confirmLabel="Delete slot"
        undoable
        onConfirm={handleDeleteSlot}
        onCancel={close}
        testId="slot-delete-dialog"
        message={
          <div className="stack">
            {dialog?.slot && (
              <p>
                {dayLabel(dialog.slot.day)} {timeText(dialog.slot)}, room {dialog.slot.room}. This weekly meeting is removed from the offering.
              </p>
            )}
          </div>
        }
      />

      <ConfirmDialog
        open={dialog?.kind === 'delete'}
        title={`Delete the ${course.code} offering?`}
        tone="danger"
        confirmLabel="Delete offering"
        undoable
        onConfirm={handleDeleteOffering}
        onCancel={close}
        testId="offering-delete-dialog"
        message={
          <div className="stack">
            <p>
              The offering of {course.name} in {termName(offering.term)} is removed with its {offering.slots.length} slot
              {offering.slots.length === 1 ? '' : 's'} and instructor links. The course stays in the catalogue.
            </p>
          </div>
        }
      />
    </div>
  );
}
