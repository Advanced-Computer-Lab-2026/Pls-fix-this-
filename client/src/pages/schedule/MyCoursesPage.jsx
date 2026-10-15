// Reqs 32, 33: the courses in the student's schedule with their credit hours and the total
// (MyCoursesPage), and one course's lecture, tutorial and lab (MyCourseDetailsPage).
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { DataTable, Icon, Spinner } from '../../components/ui';
import { TermPicker } from '../../components/schedule/TermPicker.jsx';
import { DAYS } from '../../components/schedule/WeeklySchedule.jsx';
import './schedule.css';
import { usePageTitle } from '../../components/layout/PageTitle.jsx';

const COURSE_COLUMNS = [
  { key: 'code', header: 'Code', render: (course) => <span className="tabular schedule-code">{course.code}</span> },
  { key: 'name', header: 'Course' },
  { key: 'creditHours', header: 'Credit hours', numeric: true },
];

export function MyCoursesPage() {
  const navigate = useNavigate();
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

      {result && (
        <>
          <DataTable
            columns={COURSE_COLUMNS}
            rows={result.courses}
            rowKey="code"
            emptyMessage="Your schedule has no courses."
            onRowClick={(course) => navigate(`/schedule/courses/${encodeURIComponent(course.code)}?termId=${result.termId}`)}
            caption="My courses"
            testId="my-courses"
          />
          <p className="schedule-total" data-testid="my-courses-total">
            <span>Total credit hours</span>
            <strong className="tabular">{result.totalCreditHours}</strong>
          </p>
        </>
      )}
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
