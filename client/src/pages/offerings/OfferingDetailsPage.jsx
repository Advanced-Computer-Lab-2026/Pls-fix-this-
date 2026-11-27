// Reqs 23, 25, 26, 27: one course offering with all of its slots, grouped by lecture, tutorial and
// lab, and what can be done to it: publish, edit instructors and groups, add / change / delete a
// slot, delete the offering. The server decides what's allowed; a refusal shows where it started.
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import {
  Button, ConfirmDialog, DataTable, DescriptionList, ErrorNotice, Notice, Panel, Skeleton, StatusBadge, Tabs, useToast,
} from '../../components/ui';
import { SLOT_TYPES, STATUSES, bySchedule, dayLabel, groupsText, manageGroupsLink, missingText, slotName, termName, timeText } from './offeringFields.js';
import './offerings.css';

// Every type's table has the same columns at the same widths, so the lecture, tutorial and lab tables
// line up under each other. A lecture has no lecture group or major: those cells stay empty.
function slotColumns(type, onEdit, onDelete, severalMajors) {
  const lecture = type === 'Lecture';
  return [
    { key: 'group', header: 'Group', width: '11rem', render: (s) => <strong>{`${type} ${s.groupNumber}`}</strong> },
    {
      key: 'lectureGroup',
      header: lecture ? <span className="visually-hidden">Lecture</span> : 'Lecture',
      width: '8rem',
      render: (s) => (lecture ? '' : s.lectureGroup ? `Lecture ${s.lectureGroup}` : '—'),
    },
    ...(severalMajors
      ? [{ key: 'major', header: lecture ? <span className="visually-hidden">For</span> : 'For', width: '5.5rem', render: (s) => (lecture ? '' : s.major ?? 'Either') }]
      : []),
    { key: 'day', header: 'Day', width: '8rem', render: (s) => dayLabel(s.day) },
    { key: 'time', header: 'Time', width: '9rem', render: (s) => <span className="tabular">{timeText(s)}</span> },
    { key: 'room', header: 'Room', width: '7rem' },
    { key: 'instructor', header: 'Instructor', render: (s) => s.instructor?.name ?? '—' },
    {
      key: 'seats',
      header: 'Seats',
      align: 'end',
      width: '9rem',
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
      width: '8rem',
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
  // The same course's other offerings this term (e.g. DMET 502 for CSEN semester 7 next to DMET
  // semester 5), from the term's list; only a link, so a failure just hides it
  const { data: siblings } = useLoad(
    () =>
      offering
        ? api
            .get('/course-offerings', { termId: offering.term._id })
            .then((d) => d.offerings.filter((o) => o.course.code === offering.course.code && o._id !== offering._id))
            .catch(() => [])
        : null,
    [offering?._id]
  );
  const [warnings, setWarnings] = useState(location.state?.warnings ?? []);
  const [dialog, setDialog] = useState(null); // { kind: 'delete-slot' | 'delete', slot? } (editing and slots are on the Edit page)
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

  async function toggleStatus() {
    const next = offering.status === 'published' ? 'draft' : 'published';
    setPublishing(true);
    setStatusError('');
    try {
      await api.patch(`/offerings/${id}/status`, { status: next });
      toast.success(next === 'published' ? 'Offering published' : 'Offering is a draft again');
      reload();
    } catch (e) {
      setStatusError(e);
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
      setDialogError(e);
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
      navigate(`/admin/offerings?termId=${offering.term._id}`, { replace: true });
    } catch (e) {
      setDialogError(e);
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
  // Changing or adding a slot happens on the Edit page, in its week (?slot= opens that one)
  const onEdit = (slot) => navigate(`/admin/offerings/${id}/edit?slot=${slot._id}`, { state: { fromList: location.state?.fromList } });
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
              <Button icon="edit" to={`/admin/offerings/${id}/edit`} state={{ fromList: location.state?.fromList }}>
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
        <ErrorNotice error={statusError} title="The status couldn’t change" />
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
                ...(siblings?.length
                  ? [
                      {
                        label: 'Also offered to',
                        value: (
                          <span className="offering-siblings">
                            {siblings.map((o) => (
                              <Link key={o._id} to={`/admin/offerings/${o._id}`} state={{ fromList: location.state?.fromList }}>
                                {groupsText(o.eligibleGroups)} →
                              </Link>
                            ))}
                          </span>
                        ),
                      },
                    ]
                  : []),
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
              <Button size="sm" icon="plus" to={`/admin/offerings/${id}/edit?slot=new`} state={{ fromList: location.state?.fromList }}>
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
                  {/* the same week as the edit page: each card names its lecturer or TA, empty days say "No class" */}
                  <WeeklySchedule
                    slots={offering.slots.map((s) => ({ ...s, slotId: s._id, courseCode: course.code, instructor: s.instructor?.name }))}
                    emptyText="No slots yet."
                    emptyDayText="No class"
                    showInstructor
                  />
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
            <ErrorNotice error={dialogError} />
            {manageGroupsLink(dialogError, offering, dialog?.slot) && (
              <Button size="sm" variant="primary" to={manageGroupsLink(dialogError, offering, dialog?.slot)}>
                Go to Manage groups
              </Button>
            )}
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
              <ErrorNotice error={dialogError} />
            </div>
          }
        />
      )}
    </>
  );
}
