// Req 54: a student's academic history: completed courses with grades, current courses, and the
// courses of their major still to take. Takes the university studentId, so the same component
// serves the advising student's own page, the advisor's tab and the coordinator's tab.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { DataTable, Spinner } from '../../components/ui';
import { standingLabel } from '../students/studentFormat.js';
import { courseTypeLabel, gpaText, listText } from './academicFormat.js';
import './academic.css';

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
export function AcademicHistory({ studentId, summary = true, testId = 'history' }) {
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
