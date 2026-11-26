// Reqs 46-48: one advising student's slot-change request, opened from the list.
//   46  the student, the slot they want changed (outlined in their week), their preference, the response
//   47  the current slot next to every alternative: seats left and the clashes each would cause
//   48  while it's pending: approve one of the alternatives that fits, or reject, with a note
// The server checks again on approval; the slot and the seats move together, all or nothing.
import { useRef, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import {
  Badge, Button, DataTable, DescriptionList, Dialog, Field, Notice, Panel, Skeleton, StatusBadge, TextArea, useToast,
} from '../../components/ui';
import { slotText } from '../schedule/scheduleFormat.js';

const NOTE_MAX = 500;
const DAY_NAMES = { Sat: 'Saturday', Sun: 'Sunday', Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday' };
const when = (s) => `${DAY_NAMES[s.day] ?? s.day} ${s.startTime}–${s.endTime}`;

// How an alternative fits the student's week
const fitOf = (s) => (s.full ? { label: 'Full', tone: 'danger' } : s.clashes.length ? { label: 'Clash', tone: 'warning' } : { label: 'Fits', tone: 'success' });

export function SlotChangeRequestPage() {
  const { id } = useParams();
  const location = useLocation();
  const toast = useToast();
  const { data: request, error, setData: setRequest } = useLoad(() => api.get(`/slot-change-requests/${id}`).then((d) => d.request), [id]);
  // Reloaded after a decision (reloadKey), so the seats are read again
  const { data: comparison, error: comparisonError } = useLoad(
    () => (request ? api.get(`/slot-change-requests/${id}/alternatives`) : null),
    [id, request?.status]
  );
  const { data: schedule } = useLoad(
    () =>
      request?.student?._id && request.term?._id
        ? api.get(`/students/${request.student._id}/schedule`, { termId: request.term._id }).then((d) => d.schedule).catch(() => null)
        : null,
    [request?.student?._id, request?.term?._id, request?.status]
  );
  const [deciding, setDeciding] = useState(null); // { decision, slot? }
  // Req 47 preview: the alternative whose time is tried in the student's week below
  const [previewId, setPreviewId] = useState(null);
  const weekRef = useRef(null);
  function preview(s) {
    const on = String(previewId) === String(s.slotId);
    setPreviewId(on ? null : s.slotId);
    if (!on) weekRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  const back = { to: `/slot-change-requests${location.state?.fromList ?? ''}`, label: 'Slot-change requests' };

  if (error) {
    return (
      <>
        <PageHeader title="Slot-change request" back={back} />
        <Notice tone="danger" title={error.status === 404 ? 'Request not found' : 'Couldn’t open this request'}>
          {error.message}
        </Notice>
      </>
    );
  }

  const r = request;
  const pending = r?.status === 'Pending';

  const columns = [
    {
      key: 'group',
      header: 'Group',
      render: (s) => (
        <span className="cell-two">
          <strong>
            {s.type} {s.groupNumber}
          </strong>
          <span>
            {s.lectureGroup != null ? `Lecture ${s.lectureGroup}` : 'Shared lecture'}
            {s.sameLectureGroup ? ' · their lecture group' : ''}
          </span>
        </span>
      ),
    },
    { key: 'when', header: 'Day and time', render: (s) => <span className="tabular nowrap">{when(s)}</span> },
    { key: 'room', header: 'Room', render: (s) => s.room ?? '—' },
    { key: 'instructor', header: 'Instructor', render: (s) => s.instructor ?? '—' },
    {
      key: 'seats',
      header: 'Seats left',
      align: 'end',
      render: (s) => (
        <span className="tabular nowrap">
          {s.remainingCapacity}
          <span className="text-secondary"> / {s.maxCapacity}</span>
        </span>
      ),
    },
    { key: 'clashes', header: 'Clashes with', render: (s) => (s.clashes.length ? s.clashes.join('; ') : <span className="text-secondary">Nothing</span>) },
    { key: 'fit', header: 'Fit', render: (s) => <Badge tone={fitOf(s).tone}>{fitOf(s).label}</Badge> },
    // Preview sits in the same cell as Approve (before it), so the table is no wider than before
    {
      key: 'approve',
      header: <span className="visually-hidden">{pending ? 'Preview and approve' : 'Preview'}</span>,
      align: 'end',
      render: (s) => {
        const on = String(previewId) === String(s.slotId);
        return (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)', whiteSpace: 'nowrap' }}>
            <Button size="sm" variant="secondary" aria-pressed={on} onClick={() => preview(s)} disabled={!schedule}>
              {on ? 'Hide preview' : 'Preview'}
            </Button>
            {pending && (
              <Button size="sm" variant={s.usable ? 'primary' : 'secondary'} disabled={!s.usable} onClick={() => setDeciding({ decision: 'Approved', slot: s })}>
                Approve
              </Button>
            )}
          </span>
        );
      },
    },
  ];

  const summary = comparison?.summary;

  // The week with the request's slot moved to the previewed alternative (outlined); without a
  // preview, the week as it is with the slot in question outlined
  const previewed = previewId ? (comparison?.alternatives ?? []).find((s) => String(s.slotId) === String(previewId)) : null;
  const isCurrent = (s) => String(s.slotId) === String(r?.currentSlot?.slotId);
  const weekSlots =
    schedule && previewed
      ? schedule.slots.map((s) =>
          isCurrent(s)
            ? {
                ...s,
                slotId: previewed.slotId,
                type: previewed.type,
                groupNumber: previewed.groupNumber,
                day: previewed.day,
                startTime: previewed.startTime,
                endTime: previewed.endTime,
                room: previewed.room,
                instructor: previewed.instructor,
              }
            : s
        )
      : schedule?.slots;
  const outlined = previewed ? (s) => String(s.slotId) === String(previewed.slotId) : isCurrent;

  return (
    <>
      <PageHeader
        title={r ? `${r.course?.code ?? 'Slot'} ${r.componentType} · ${r.student.fullName}` : 'Slot-change request'}
        subtitle={r && `Submitted ${formatDateTime(r.createdAt)}`}
        back={back}
        actions={
          r &&
          (pending ? (
            <>
              <StatusBadge status={r.status} />
              <Button variant="destructive" onClick={() => setDeciding({ decision: 'Rejected' })}>
                Reject
              </Button>
            </>
          ) : (
            <StatusBadge status={r.status} />
          ))
        }
      />
      <div className="stack">
        {pending && (
          <Notice tone="info" title="Pick a replacement to approve">
            Approve one of the alternatives that fits below, or reject the request. The student keeps their slot until you decide.
          </Notice>
        )}

        <div className="split">
          <Panel title="Request">
            {!r ? (
              <Skeleton width="70%" />
            ) : (
              <DescriptionList
                columns={2}
                items={[
                  { label: 'Student', value: `${r.student.fullName} · ${r.student.studentId}` },
                  { label: 'Major and semester', value: r.student.major && `${r.student.major}, semester ${r.student.currentSemester}` },
                  { label: 'Advisor', value: r.student.advisor?.fullName ?? 'Not assigned' },
                  { label: 'Term', value: r.term?.name },
                  { label: 'Course', value: r.course && `${r.course.code} ${r.course.name}` },
                  { label: 'Current slot', value: slotText(r.currentSlot) },
                  { label: 'Schedule status', value: r.schedule ? <StatusBadge status={r.schedule.status} /> : 'No schedule' },
                  { label: 'Student’s preference', value: r.preferenceNote || 'No note', wide: true },
                ]}
              />
            )}
          </Panel>
          <Panel title="Response">
            {!r ? (
              <Skeleton width="60%" />
            ) : r.status === 'Withdrawn' ? (
              <p className="text-callout text-secondary">The student withdrew it on {formatDateTime(r.withdrawnAt)}.</p>
            ) : !r.response ? (
              <p className="text-callout text-secondary">Waiting for your decision.</p>
            ) : (
              <div className="stack-sm">
                <p className="text-callout">
                  <StatusBadge status={r.status} /> by {r.response.respondedBy?.name ?? '—'} on {formatDateTime(r.response.respondedAt)}
                </p>
                {r.response.approvedSlot && <p className="text-callout">New slot: {slotText(r.response.approvedSlot)}</p>}
                {r.response.note && <p className="text-callout">{r.response.note}</p>}
              </div>
            )}
          </Panel>
        </div>

        {/* Req 47 */}
        <Panel
          padded={false}
          title="Compare alternatives"
          description={
            comparison
              ? `Current: ${comparison.current.type} ${comparison.current.groupNumber}, ${when(comparison.current)}, room ${comparison.current.room} · ${comparison.current.remainingCapacity} of ${comparison.current.maxCapacity} seats left`
              : 'The other groups of this course the student could move to.'
          }
          actions={
            summary &&
            summary.alternatives > 0 && <Badge tone={summary.usable ? 'success' : 'warning'}>{`${summary.usable} of ${summary.alternatives} fit`}</Badge>
          }
        >
          {comparisonError ? (
            <div className="panel-body">
              <Notice tone="danger">{comparisonError.message}</Notice>
            </div>
          ) : (
            <DataTable
              label="Alternatives"
              columns={columns}
              rows={comparison?.alternatives ?? []}
              rowKey={(s) => s.slotId}
              loading={!comparison}
              empty={{
                icon: 'swap',
                title: 'No alternative',
                text: `No other ${r?.componentType?.toLowerCase() ?? 'slot'} of ${r?.course?.code ?? 'this course'} is open to this student in the term.`,
              }}
            />
          )}
        </Panel>

        <div ref={weekRef}>
          <Panel
            title={previewed ? 'Preview: the student’s week after the change' : 'The student’s week'}
            description={
              previewed
                ? `${previewed.type} ${previewed.groupNumber}, ${when(previewed)}${previewed.room ? `, room ${previewed.room}` : ''}, is outlined in place of their current slot.${previewed.clashes.length ? ` It clashes with ${previewed.clashes.join('; ')}.` : ''}`
                : 'The slot in question is outlined.'
            }
            actions={
              previewed && (
                <Button size="sm" variant="secondary" onClick={() => setPreviewId(null)}>
                  Hide preview
                </Button>
              )
            }
          >
            {schedule ? (
              <WeeklySchedule slots={weekSlots} highlight={outlined} />
            ) : (
              <p className="text-callout text-secondary">{r ? 'The schedule isn’t available.' : ''}</p>
            )}
          </Panel>
        </div>
      </div>

      {deciding && (
        <DecisionDialog
          requestId={id}
          deciding={deciding}
          onClose={() => setDeciding(null)}
          onDecided={(answered) => {
            setDeciding(null);
            setRequest(answered);
            toast.success(answered.status === 'Approved' ? 'Approved: the student was moved' : 'Request rejected');
          }}
        />
      )}
    </>
  );
}

// Req 48: approve the chosen alternative, or reject; an optional note the student sees
function DecisionDialog({ requestId, deciding, onClose, onDecided }) {
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const approving = deciding.decision === 'Approved';
  const slot = deciding.slot;

  async function submit() {
    setSaving(true);
    setError('');
    try {
      const { request } = await api.patch(`/slot-change-requests/${requestId}/decision`, {
        decision: deciding.decision,
        ...(approving ? { approvedSlotId: slot.slotId } : {}),
        responseNote: note.trim(),
      });
      onDecided(request);
    } catch (e) {
      // e.g. 409: someone took the last seat, or another staff member answered meanwhile
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title={approving ? `Approve ${slot.type} ${slot.groupNumber}?` : 'Reject the request?'}
      description={
        approving
          ? `The student moves to ${slot.type} ${slot.groupNumber}, ${when(slot)}, room ${slot.room}. Their old seat is freed and the new one taken at once; the schedule stays Ready for Student Review.`
          : 'The student keeps their current slot.'
      }
      onClose={onClose}
      submitLabel={approving ? 'Approve and move' : 'Reject'}
      destructive={!approving}
      onSubmit={submit}
      submitting={saving}
    >
      {error && <Notice tone="danger">{error}</Notice>}
      <Field label="Note to the student" optional hint={`${note.length}/${NOTE_MAX}`}>
        <TextArea value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} rows={3} />
      </Field>
    </Dialog>
  );
}
