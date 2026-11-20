// Reqs 23, 25, 26, 27: one course offering with all of its slots, grouped by lecture, tutorial and
// lab, and what can be done to it: publish, edit instructors and groups, add / change / delete a
// slot, delete the offering. The server decides what's allowed; a refusal shows where it started.
import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import {
  Button, ConfirmDialog, DataTable, DescriptionList, Notice, Panel, Skeleton, StatusBadge, Tabs, useToast,
} from '../../components/ui';
import { OfferingEditDialog } from './OfferingEditDialog.jsx';
import { SlotDialog } from './SlotDialog.jsx';
import { SLOT_TYPES, STATUSES, bySchedule, dayLabel, groupsText, missingText, slotName, termName, timeText } from './offeringFields.js';
import './offerings.css';

function slotColumns(type, onEdit, onDelete, severalMajors) {
  return [
    { key: 'group', header: 'Group', render: (s) => <strong>{`${type} ${s.groupNumber}`}</strong> },
    ...(type === 'Lecture' ? [] : [{ key: 'lectureGroup', header: 'Lecture', render: (s) => (s.lectureGroup ? `Lecture ${s.lectureGroup}` : '—') }]),
    ...(type === 'Lecture' || !severalMajors ? [] : [{ key: 'major', header: 'For', render: (s) => s.major ?? 'Either' }]),
    { key: 'day', header: 'Day', render: (s) => dayLabel(s.day) },
    { key: 'time', header: 'Time', render: (s) => <span className="tabular">{timeText(s)}</span> },
    { key: 'room', header: 'Room' },
    { key: 'instructor', header: 'Instructor', render: (s) => s.instructor?.name ?? '—' },
    {
      key: 'seats',
      header: 'Seats',
      align: 'end',
      render: (s) => (
        <span className="tabular nowrap">
          {s.assignedCount}/{s.maxCapacity}
          <span className="text-secondary"> · {s.remainingCapacity} left</span>
        </span>
      ),
    },
    {
      key: 'actions',
      header: <span className="visually-hidden">Actions</span>,
      align: 'end',
      render: (s) => (
        <span className="inline nowrap inline-end">
          <Button size="sm" variant="plain" icon="edit" iconOnly label={`Change ${slotName(s)}`} onClick={() => onEdit(s)} />
          <Button size="sm" variant="plain" icon="trash" iconOnly label={`Delete ${slotName(s)}`} onClick={() => onDelete(s)} />
        </span>
      ),
    },
  ];
}

export function OfferingDetailsPage() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const { data: offering, error, reload, setData: setOffering } = useLoad(
    () => api.get(`/course-offerings/${id}`).then((d) => d.offering),
    [id]
  );
  const { data: gaps } = useLoad(
    () => (offering ? api.get(`/course-offerings/${offering._id}/missing-groups`).then((d) => d.offerings).catch(() => []) : null),
    [offering]
  );
  const [warnings, setWarnings] = useState(location.state?.warnings ?? []);
  const [dialog, setDialog] = useState(null); // { kind: 'edit' | 'slot' | 'delete-slot' | 'delete', slot? }
  const [working, setWorking] = useState(false);
  const [dialogError, setDialogError] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [statusError, setStatusError] = useState('');
  // The open tab lives in the URL (?tab=week), so it can be reloaded, linked to and left with Back
  const [query, setQuery] = useQueryState();
  const tab = query.tab === 'week' ? 'week' : 'slots';
  const setTab = (next) => setQuery({ tab: next === 'slots' ? '' : next });

  const close = () => {
    setDialog(null);
    setDialogError('');
  };

  function saved(result, what) {
    setOffering(result.offering);
    setWarnings(result.warnings ?? []);
    toast.success(what === 'added' ? 'Slot added' : what === 'changed' ? 'Slot changed' : 'Offering saved');
    close();
  }

  async function toggleStatus() {
    const next = offering.status === 'published' ? 'draft' : 'published';
    setPublishing(true);
    setStatusError('');
    try {
      await api.patch(`/offerings/${id}/status`, { status: next });
      toast.success(next === 'published' ? 'Offering published' : 'Offering is a draft again');
      reload();
    } catch (e) {
      setStatusError(e.message);
    } finally {
      setPublishing(false);
    }
  }

  async function deleteSlot() {
    setWorking(true);
    setDialogError('');
    try {
      const result = await api.del(`/course-offerings/${id}/slots/${dialog.slot._id}`);
      toast.success(result.message);
      setWarnings(result.warnings ?? []);
      close();
      reload();
    } catch (e) {
      setDialogError(e.message);
    } finally {
      setWorking(false);
    }
  }

  async function deleteOffering() {
    setWorking(true);
    setDialogError('');
    try {
      const result = await api.del(`/course-offerings/${id}`);
      toast.success(result.message);
      navigate(`/admin/offerings?termId=${offering.term._id}`);
    } catch (e) {
      setDialogError(e.message);
      setWorking(false);
    }
  }

  const back = {
    to: `/admin/offerings${location.state?.fromList ?? (offering ? `?termId=${offering.term._id}` : '')}`,
    label: 'Course offerings',
  };

  if (error) {
    return (
      <>
        <PageHeader title="Offering" back={back} />
        <Notice tone="danger" title={error.status === 404 ? 'Offering not found' : 'Couldn’t load this offering'}>
          {error.status === 404 ? 'It may have been deleted.' : error.message}
        </Notice>
      </>
    );
  }

  const course = offering?.course;
  const severalMajors = offering ? new Set(offering.eligibleGroups.map((g) => g.major)).size > 1 : false;
  const onEdit = (slot) => setDialog({ kind: 'slot', slot });
  const onDelete = (slot) => setDialog({ kind: 'delete-slot', slot });

  return (
    <>
      <PageHeader
        title={course ? `${course.code} · ${course.name}` : 'Offering'}
        subtitle={offering && termName(offering.term)}
        back={back}
        actions={
          offering && (
            <>
              <StatusBadge status={offering.status} label={STATUSES[offering.status]?.label} />
              <Button icon="edit" onClick={() => setDialog({ kind: 'edit' })}>
                Edit
              </Button>
              <Button to={`/admin/offerings/${id}/adjust`}>Check against course hours</Button>
              <Button variant="destructive" icon="trash" onClick={() => setDialog({ kind: 'delete' })}>
                Delete
              </Button>
              <Button variant={offering.status === 'published' ? 'secondary' : 'primary'} onClick={toggleStatus} loading={publishing}>
                {offering.status === 'published' ? 'Unpublish' : 'Publish'}
              </Button>
            </>
          )
        }
      />

      <div className="stack">
        {statusError && <Notice tone="danger" title="The status couldn’t change">{statusError}</Notice>}
        {warnings.length > 0 && (
          <Notice tone="warning" title="Saved. Worth checking:">
            <ul>
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </Notice>
        )}
        {gaps?.length > 0 && (
          <Notice
            tone="info"
            title={`${gaps.length === 1 ? 'Another course' : `${gaps.length} other courses`} of this study group ${gaps.length === 1 ? 'has' : 'have'} fewer groups`}
            action={
              <Button size="sm" to={`/admin/offerings/${id}/groups`}>
                Add them
              </Button>
            }
          >
            {gaps.map((g) => `${g.course.code} lacks ${missingText(g.missing)}`).join('; ')}.
          </Notice>
        )}

        <Panel title="Details">
          {!offering ? (
            <Skeleton width="70%" />
          ) : (
            <DescriptionList
              items={[
                { label: 'Course', value: `${course.code} ${course.name}` },
                { label: 'Credit hours', value: course.creditHours },
                { label: 'Term', value: termName(offering.term) },
                { label: 'Eligible groups', value: groupsText(offering.eligibleGroups) },
                { label: 'Instructors', value: offering.instructors.map((i) => i.name).join(', ') },
                { label: 'Slots', value: offering.slots.length },
              ]}
            />
          )}
        </Panel>

        <Panel
          padded={false}
          title="Slots"
          description="Each row is one weekly meeting."
          actions={
            offering && (
              <Button size="sm" icon="plus" onClick={() => setDialog({ kind: 'slot', slot: null })}>
                Add a slot
              </Button>
            )
          }
        >
          {offering && (
            <>
              <div className="offering-tabs">
                <Tabs
                  label="Slots"
                  value={tab}
                  onChange={setTab}
                  tabs={[{ id: 'slots', label: 'By group', count: offering.slots.length }, { id: 'week', label: 'Week' }]}
                />
              </div>
              {tab === 'week' ? (
                <div className="panel-body">
                  <WeeklySchedule slots={offering.slots.map((s) => ({ ...s, slotId: s._id, courseCode: course.code }))} emptyText="No slots yet." />
                </div>
              ) : offering.slots.length === 0 ? (
                <div className="panel-body">
                  <p className="text-callout text-secondary">No slots yet. Add the lecture, tutorial and lab meetings.</p>
                </div>
              ) : (
                SLOT_TYPES.map((type) => {
                  const slots = offering.slots.filter((s) => s.type === type).sort(bySchedule);
                  if (!slots.length) return null;
                  return (
                    <section key={type} className="offering-type">
                      <h3 className="offering-type-title text-footnote">
                        {type}s <span className="text-secondary">· {slots.length}</span>
                      </h3>
                      <DataTable label={`${type} slots`} columns={slotColumns(type, onEdit, onDelete, severalMajors)} rows={slots} />
                    </section>
                  );
                })
              )}
            </>
          )}
        </Panel>
      </div>

      {dialog?.kind === 'edit' && <OfferingEditDialog offering={offering} onDone={saved} onCancel={close} />}
      {dialog?.kind === 'slot' && <SlotDialog offering={offering} slot={dialog.slot} onDone={saved} onCancel={close} />}

      <ConfirmDialog
        open={dialog?.kind === 'delete-slot'}
        destructive
        title={dialog?.slot ? `Delete ${slotName(dialog.slot)}?` : ''}
        confirmLabel="Delete slot"
        loading={working}
        onConfirm={deleteSlot}
        onCancel={close}
        message={
          <div className="stack-sm">
            {dialog?.slot && (
              <p>
                {dayLabel(dialog.slot.day)} {timeText(dialog.slot)}, room {dialog.slot.room}. This weekly meeting is removed from the offering.
              </p>
            )}
            {dialogError && <Notice tone="danger">{dialogError}</Notice>}
          </div>
        }
      />
      {offering && (
        <ConfirmDialog
          open={dialog?.kind === 'delete'}
          destructive
          title={`Delete the ${course.code} offering?`}
          confirmLabel="Delete offering"
          loading={working}
          onConfirm={deleteOffering}
          onCancel={close}
          message={
            <div className="stack-sm">
              <p>
                The offering in {termName(offering.term)} is removed with its {offering.slots.length} slot{offering.slots.length === 1 ? '' : 's'}.
                The course stays in the catalogue.
              </p>
              {dialogError && <Notice tone="danger">{dialogError}</Notice>}
            </div>
          }
        />
      )}
    </>
  );
}
