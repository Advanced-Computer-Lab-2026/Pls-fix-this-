// Req 33: one registered course: its lecture, tutorial and lab slots, with times, rooms and instructors
import { useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, DataTable, Notice, Panel } from '../../components/ui';
import { DAYS } from '../../components/schedule/WeeklySchedule.jsx';

const TYPE_TONES = { Lecture: 'accent', Tutorial: 'success', Lab: 'warning' };
const COLUMNS = [
  { key: 'type', header: 'Type', render: (s) => <Badge tone={TYPE_TONES[s.type]}>{`${s.type} ${s.groupNumber}`}</Badge> },
  { key: 'day', header: 'Day', render: (s) => DAYS.find((d) => d.key === s.day)?.label ?? s.day },
  { key: 'time', header: 'Time', render: (s) => <span className="tabular">{`${s.startTime}–${s.endTime}`}</span> },
  { key: 'room', header: 'Room' },
  { key: 'instructor', header: 'Instructor', render: (s) => s.instructor ?? '—' },
];

export function MyCourseDetailsPage() {
  const { courseCode } = useParams();
  const { data, error } = useLoad(() => api.get(`/schedules/me/courses/${encodeURIComponent(courseCode)}`), [courseCode]);

  return (
    <>
      <PageHeader
        title={data ? `${data.course.code} · ${data.course.name}` : courseCode}
        subtitle={data && `${data.slots.length} weekly meeting${data.slots.length === 1 ? '' : 's'}`}
        back={{ to: '/schedule/courses', label: 'My courses' }}
      />
      {error && (
        <Notice tone="danger" title={error.status === 404 ? 'Not in your schedule' : 'Couldn’t load this course'}>
          {error.message}
        </Notice>
      )}
      <Panel padded={false} title="Meetings">
        <DataTable label="Course meetings" columns={COLUMNS} rows={data?.slots ?? []} rowKey={(s) => s.slotId} loading={!data && !error} />
      </Panel>
    </>
  );
}
