// Req 46: one advising student's slot-change request, opened from the list: the student, the slot
// they want changed with their week around it, their preference, and the response once there is one.
import { useLocation, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import { DescriptionList, Notice, Panel, Skeleton, StatusBadge } from '../../components/ui';
import { slotText } from '../schedule/scheduleFormat.js';

export function SlotChangeRequestPage() {
  const { id } = useParams();
  const location = useLocation();
  const { data: request, error } = useLoad(() => api.get(`/slot-change-requests/${id}`).then((d) => d.request), [id]);
  const { data: schedule } = useLoad(
    () =>
      request?.student?._id && request.term?._id
        ? api.get(`/students/${request.student._id}/schedule`, { termId: request.term._id }).then((d) => d.schedule).catch(() => null)
        : null,
    [request]
  );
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
  return (
    <>
      <PageHeader
        title={r ? `${r.course?.code ?? 'Slot'} ${r.componentType} · ${r.student.fullName}` : 'Slot-change request'}
        subtitle={r && `Submitted ${formatDateTime(r.createdAt)}`}
        back={back}
        actions={r && <StatusBadge status={r.status} />}
      />
      <div className="stack">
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
              <p className="text-callout text-secondary">Waiting for an advisor or coordinator to answer.</p>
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
        <Panel title="The student’s week" description="The slot in question is outlined.">
          {schedule ? (
            <WeeklySchedule slots={schedule.slots} highlight={(s) => String(s.slotId) === String(r?.currentSlot?.slotId)} />
          ) : (
            <p className="text-callout text-secondary">{r ? 'The schedule isn’t available.' : ''}</p>
          )}
        </Panel>
      </div>
    </>
  );
}
