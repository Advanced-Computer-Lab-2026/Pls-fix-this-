// Req 33: one registered course: its lecture, tutorial and lab slots, with times, rooms and instructors,
// laid out on the week grid (the same one as My schedule) so the timings read as a timetable
import { useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Notice, Panel, Skeleton } from '../../components/ui';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';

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
      <Panel title="Weekly timetable">
        {data ? (
          <WeeklySchedule
            // The course's name is the page title, so each card shows just its code, group, room and instructor
            slots={data.slots.map((s) => ({ ...s, courseCode: data.course.code, courseName: undefined }))}
            emptyText="This course has no meetings yet."
            emptyDayText="No class"
            showInstructor
          />
        ) : (
          !error && <Skeleton width="100%" height="16rem" />
        )}
      </Panel>
    </>
  );
}
