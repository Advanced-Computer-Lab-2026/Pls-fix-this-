// Req 54: a student's academic history: completed courses with grades, current courses, and the
// courses of their major still to take. Takes the university studentId, so the same component
// serves the advising student's own page, the advisor's tab and the coordinator's tab.
// layout="cards" (the student's own page): the record as number tiles, a progress bar through the
// major, and Completed / Current / Remaining as three columns of course cards. Staff keep the tables.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { DataTable, Spinner } from '../../components/ui';
import { standingLabel } from '../students/studentFormat.js';
import { courseTypeLabel, gpaText, gradeTone, historyProgress, listText } from './academicFormat.js';
import './academic.css';

// How many course cards a column shows before "Show all"
const COLUMN_PREVIEW = 6;

// One column of course cards with a charcoal (or mint) head; long lists open with "Show all"
function CourseColumn({ title, count, tone, courses, renderCourse, emptyMessage, testId }) {
  const [open, setOpen] = useState(false);
  const shown = open ? courses : courses.slice(0, COLUMN_PREVIEW);
  return (
    <section className={`history-column ${tone === 'mint' ? 'is-mint' : ''}`} data-testid={testId}>
      <header className="history-column-head">
        <span className="history-column-kicker">{title}</span>
        <strong className="history-column-count tabular">
          {count} {count === 1 ? 'course' : 'courses'}
        </strong>
      </header>
      <ul className="history-column-list">
        {courses.length === 0 && <li className="history-empty">{emptyMessage}</li>}
        {shown.map(renderCourse)}
      </ul>
      {courses.length > COLUMN_PREVIEW && (
        <button type="button" className="history-more" onClick={() => setOpen((value) => !value)}>
          {open ? 'Show fewer' : `Show all ${courses.length}`}
        </button>
      )}
    </section>
  );
}

function HistoryCards({ history, testId }) {
  const { student } = history;
  const progress = historyProgress(history);
  const share = (n) => (progress.total ? `${(n / progress.total) * 100}%` : '0%');
  const tiles = [
    { key: 'gpa', label: 'GPA', value: gpaText(student.gpa), strong: true },
    { key: 'completedHours', label: 'Completed hours', value: student.completedHours ?? '—' },
    { key: 'currentSemester', label: 'Current semester', value: student.currentSemester ?? '—' },
    { key: 'standing', label: 'Standing', value: student.academicStanding ? standingLabel(student.academicStanding) : '—', small: true },
    { key: 'advisor', label: 'Advisor', value: student.assignedAdvisor?.fullName ?? '—', small: true },
  ];

  return (
    <div className="stack academic history-cards" data-testid={testId}>
      <dl className="history-tiles">
        {tiles.map((tile) => (
          <div key={tile.key} className={`history-tile ${tile.strong ? 'is-strong' : ''}`}>
            <dt>{tile.label}</dt>
            <dd className={`tabular ${tile.small ? 'is-small' : ''}`} data-testid={`${testId}-${tile.key}`}>
              {tile.value}
            </dd>
          </div>
        ))}
      </dl>

      {progress.total > 0 && (
        <div className="history-progress" data-testid={`${testId}-progress`}>
          <div className="history-progress-text">
            <strong>Your {student.major ?? 'major'} so far</strong>
            <span className="muted tabular">
              {progress.completed} completed · {progress.current} current · {progress.remaining} remaining courses
            </span>
          </div>
          <div
            className="history-progress-bar"
            role="img"
            aria-label={`${progress.completed} of ${progress.total} courses completed, ${progress.current} in progress`}
          >
            <span className="is-done" style={{ width: share(progress.completed) }} />
            <span className="is-current" style={{ width: share(progress.current) }} />
          </div>
        </div>
      )}

      <div className="history-columns">
        <CourseColumn
          title="Completed"
          count={progress.completed}
          courses={history.completedCourses}
          emptyMessage="No completed courses yet"
          testId={`${testId}-completed`}
          renderCourse={(course) => (
            <li key={courseKey(course)} className="history-course is-raised">
              <span className="history-course-text">
                <strong>{course.courseName}</strong>
                <span className="tabular">
                  {course.courseCode} · {course.season} · {course.creditHours} CH
                  {course.attempt > 1 ? ` · attempt ${course.attempt}` : ''}
                </span>
              </span>
              <span className={`grade-pill is-${gradeTone(course.gradePoints)}`}>{course.grade ?? '—'}</span>
            </li>
          )}
        />
        <CourseColumn
          title="Current"
          tone="mint"
          count={progress.current}
          courses={history.currentCourses}
          emptyMessage="No courses this term"
          testId={`${testId}-current`}
          renderCourse={(course) => (
            <li key={courseKey(course)} className="history-course is-plain">
              <span className="history-course-text">
                <strong>{course.courseName}</strong>
                <span className="tabular">
                  {course.courseCode} · {course.creditHours} CH · {course.season} {course.academicYear}
                </span>
              </span>
            </li>
          )}
        />
        <CourseColumn
          title={`Remaining in ${student.major ?? 'your major'}`}
          count={progress.remaining}
          courses={history.remainingCourses}
          emptyMessage="No remaining courses"
          testId={`${testId}-remaining`}
          renderCourse={(course) => (
            <li key={course.courseCode} className="history-course is-outlined">
              <span className="history-course-text">
                <span className="history-course-title">
                  <strong>{course.courseName}</strong>
                  <span className="history-course-type">{courseTypeLabel(course.courseType)}</span>
                </span>
                <span className="tabular">
                  {course.courseCode} · {course.creditHours} CH
                  {course.recommendedSemester ? ` · semester ${course.recommendedSemester}` : ''}
                  {course.offeringSeasons?.length ? ` · ${listText(course.offeringSeasons)}` : ''}
                </span>
                {course.prerequisites?.length > 0 && (
                  <span>Needs {listText(course.prerequisites.map((p) => p.courseCode))}</span>
                )}
              </span>
            </li>
          )}
        />
      </div>
    </div>
  );
}

const courseKey = (row) => `${row.courseCode}-${row.academicYear ?? ''}-${row.season ?? ''}-${row.attempt ?? ''}`;

const COMPLETED_COLUMNS = [
  { key: 'courseCode', header: 'Code' },
  { key: 'courseName', header: 'Course' },
  { key: 'season', header: 'Term' },
  { key: 'attempt', header: 'Attempt' },
  { key: 'creditHours', header: 'Hours', numeric: true },
  { key: 'grade', header: 'Grade' },
];

const CURRENT_COLUMNS = [
  { key: 'courseCode', header: 'Code' },
  { key: 'courseName', header: 'Course' },
  { key: 'creditHours', header: 'Hours', numeric: true },
  { key: 'term', header: 'Term', render: (row) => `${row.season} ${row.academicYear}` },
];

const REMAINING_COLUMNS = [
  { key: 'courseCode', header: 'Code' },
  { key: 'courseName', header: 'Course' },
  { key: 'creditHours', header: 'Hours', numeric: true },
  { key: 'courseType', header: 'Type', render: (row) => courseTypeLabel(row.courseType) },
  { key: 'recommendedSemester', header: 'Semester', numeric: true },
  {
    key: 'prerequisites',
    header: 'Prerequisites',
    render: (row) => listText(row.prerequisites?.map((p) => p.courseCode)),
  },
  { key: 'offeringSeasons', header: 'Offered in', render: (row) => listText(row.offeringSeasons) },
];

// summary: false where a StudentHeader above already shows the same facts (the advisor's tab)
export function AcademicHistory({ studentId, summary = true, layout = 'tables', testId = 'history' }) {
  const [history, setHistory] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setHistory(null);
    setError('');
    api
      .get(`/academic-records/${studentId}/history`)
      .then((data) => !cancelled && setHistory(data))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [studentId]);

  if (error) {
    return (
      <p role="alert" className="notice notice-danger" data-testid={`${testId}-error`}>
        {error}
      </p>
    );
  }
  if (!history) return <Spinner label="Loading academic history" />;
  if (layout === 'cards') return <HistoryCards history={history} testId={testId} />;

  const { student } = history;
  const facts = [
    { key: 'advisor', label: 'Advisor', value: student.assignedAdvisor?.fullName },
    { key: 'major', label: 'Major', value: student.major },
    { key: 'gpa', label: 'GPA', value: gpaText(student.gpa) },
    { key: 'completedHours', label: 'Completed hours', value: student.completedHours },
    { key: 'currentSemester', label: 'Current semester', value: student.currentSemester },
    { key: 'standing', label: 'Standing', value: student.academicStanding && standingLabel(student.academicStanding) },
  ];

  return (
    <div className="stack academic" data-testid={testId}>
      {summary && (
        <dl className="facts academic-facts">
          {facts.map((fact) => (
            <div className="fact" key={fact.key}>
              <dt>{fact.label}</dt>
              <dd data-testid={`${testId}-${fact.key}`}>{fact.value ?? '—'}</dd>
            </div>
          ))}
        </dl>
      )}

      <section className="stack academic-section">
        <h3>Completed courses</h3>
        <DataTable
          columns={COMPLETED_COLUMNS}
          rows={history.completedCourses}
          rowKey={courseKey}
          emptyMessage="No completed courses yet"
          caption="Completed courses"
          testId={`${testId}-completed`}
        />
      </section>

      <section className="stack academic-section">
        <h3>Current courses</h3>
        <DataTable
          columns={CURRENT_COLUMNS}
          rows={history.currentCourses}
          rowKey={courseKey}
          emptyMessage="No courses this term"
          caption="Current courses"
          testId={`${testId}-current`}
        />
      </section>

      <section className="stack academic-section">
        <h3>Remaining courses</h3>
        <DataTable
          columns={REMAINING_COLUMNS}
          rows={history.remainingCourses}
          rowKey="courseCode"
          emptyMessage="No remaining courses"
          caption="Remaining courses"
          testId={`${testId}-remaining`}
        />
      </section>
    </div>
  );
}
