// Reqs 32, 33: the courses in the student's schedule with their credit hours and the total
// (MyCoursesPage), and one course's lecture, tutorial and lab (MyCourseDetailsPage).
// My courses shows the courses as one column per department; hovering a column (or moving focus
// into it) fills it with mint and slides its courses aside, and each course opens its details.
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { useCountUp } from '../../hooks/useCountUp.js';
import { DataTable, Icon, Spinner } from '../../components/ui';
import { TermPicker } from '../../components/schedule/TermPicker.jsx';
import { DAYS } from '../../components/schedule/WeeklySchedule.jsx';
import campusPhoto from '../../assets/guc-campus.jpg';
import { groupByDepartment } from './scheduleFormat.js';
import './schedule.css';
import { usePageTitle } from '../../components/layout/PageTitle.jsx';

// Each column shows a different part of the campus photo
const PHOTO_FOCUS = ['30% 40%', '70% 55%', '55% 20%', '15% 80%', '85% 70%', '45% 90%'];

// One number of the strip above the columns, counting up when the page opens
function CountStat({ label, value }) {
  const shown = useCountUp(value);
  return (
    <div>
      <dt>{label}</dt>
      <dd className="tabular">{shown}</dd>
    </div>
  );
}

function DepartmentColumns({ courses, termId }) {
  const groups = groupByDepartment(courses);
  return (
    <div className="courses-columns" data-testid="my-courses">
      {groups.map((group, index) => (
        <section
          key={group.department}
          className="courses-column"
          style={{ '--column-delay': `${index * 110}ms` }}
          aria-labelledby={`courses-dept-${group.department}`}
          data-testid={`my-courses-${group.department}`}
        >
          <header className="courses-column-head">
            <span className="courses-column-kicker">Department</span>
            <h2 id={`courses-dept-${group.department}`}>{group.department}</h2>
            <span className="courses-column-meta tabular">
              {group.courses.length} {group.courses.length === 1 ? 'course' : 'courses'} · {group.creditHours} CH
            </span>
          </header>
          <div className="courses-column-photo" aria-hidden="true">
            <img src={campusPhoto} alt="" decoding="async" style={{ objectPosition: PHOTO_FOCUS[index % PHOTO_FOCUS.length] }} />
          </div>
          <ul className="courses-column-list">
            {group.courses.map((course, i) => (
              <li key={course.code} style={{ '--pill-index': i }}>
                <Link
                  to={`/schedule/courses/${encodeURIComponent(course.code)}?termId=${termId}`}
                  className="courses-pill"
                  data-testid={`my-courses-${course.code}`}
                >
                  <span className="courses-pill-name">{course.name}</span>
                  <span className="courses-pill-meta tabular">
                    {course.code} · {course.creditHours} CH
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function MyCoursesPage() {
  const [query] = useQueryState();
  const { termId } = query;
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(0);

  useEffect(() => {
    if (!termId) return; // the term picker puts its default into the URL first
    const id = ++requestId.current;
    setLoading(true);
    setResult(null);
    setUnavailable(false);
    setError('');
    api
      .get('/schedules/me/courses', { termId })
      .then((data) => id === requestId.current && setResult(data))
      .catch((err) => {
        if (id !== requestId.current) return;
        if (err.status === 403 || err.status === 404) setUnavailable(true);
        else setError(err.message);
      })
      .finally(() => id === requestId.current && setLoading(false));
  }, [termId]);

  return (
    <div className="page" data-testid="my-courses-page">
      <header className="page-header">
        <div>
          <h1>My courses</h1>
          <p>The courses in your schedule this term. Open one to see where and when it meets.</p>
        </div>
      </header>

      <div className="schedule-tools">
        <TermPicker testId="my-courses-term" />
      </div>

      {error && (
        <p role="alert" className="notice notice-danger" data-testid="my-courses-error">
          {error}
        </p>
      )}
      {termId && loading && <Spinner />}
      {unavailable && (
        <p className="panel empty-state" data-testid="my-courses-unavailable">
          Your schedule is not available yet.
        </p>
      )}

      {result &&
        (result.courses.length === 0 ? (
          <p className="panel empty-state" data-testid="my-courses-empty">
            Your schedule has no courses.
          </p>
        ) : (
          <>
            <dl className="courses-stats">
              <CountStat label="Courses" value={result.courses.length} />
              <CountStat label="Departments" value={groupByDepartment(result.courses).length} />
              <div data-testid="my-courses-total">
                <dt>Total credit hours</dt>
                <dd className="tabular">{result.totalCreditHours}</dd>
              </div>
            </dl>
            <DepartmentColumns courses={result.courses} termId={result.termId} />
          </>
        ))}
    </div>
  );
}

const dayLabel = (key) => DAYS.find((day) => day.key === key)?.label ?? key;
const SLOT_COLUMNS = [
  { key: 'type', header: 'Part' },
  { key: 'groupNumber', header: 'Group', numeric: true },
  { key: 'day', header: 'Day', render: (slot) => dayLabel(slot.day) },
  { key: 'time', header: 'Time', render: (slot) => <span className="tabular">{`${slot.startTime}–${slot.endTime}`}</span> },
  { key: 'room', header: 'Room' },
  { key: 'instructor', header: 'Instructor', render: (slot) => slot.instructor ?? '—' },
];

export function MyCourseDetailsPage() {
  const { courseCode } = useParams();
  usePageTitle(courseCode);
  const [query] = useQueryState();
  const { termId } = query;
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setResult(null);
    setError('');
    api
      .get(`/schedules/me/courses/${encodeURIComponent(courseCode)}`, { termId })
      .then((data) => !cancelled && setResult(data))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [courseCode, termId]);

  const back = (
    <Link to={`/schedule/courses${termId ? `?termId=${termId}` : ''}`} className="schedule-back" data-testid="my-course-back">
      <Icon name="chevronLeft" size={16} /> My courses
    </Link>
  );

  if (error) {
    return (
      <div className="page" data-testid="my-course-page">
        {back}
        <p className="notice notice-danger" data-testid="my-course-error">
          {error}
        </p>
      </div>
    );
  }
  if (!result) return <Spinner fullPage />;

  return (
    <div className="page" data-testid="my-course-page">
      {back}
      <header className="page-header">
        <div>
          <h1>
            <span className="tabular">{result.course.code}</span> {result.course.name}
          </h1>
          <p>Your lecture, tutorial and lab for this course.</p>
        </div>
      </header>
      <DataTable columns={SLOT_COLUMNS} rows={result.slots} rowKey="slotId" caption={`Classes of ${result.course.code}`} testId="my-course" />
    </div>
  );
}
