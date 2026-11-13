// Req 70: the other courses (besides req 61's mandatory candidates) an advising student is eligible
// to take in the chosen term. For the advisor's and coordinator's student pages. The server decides
// eligibility; this shows the list in its order (earlier and current semesters first, future last)
// and, folded away, every other course with the reasons it is left out.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { DataTable, Spinner, StatusBadge } from '../../components/ui';
import { TermPicker } from '../../components/schedule/TermPicker.jsx';

const PROGRESSION = {
  earlier: { label: 'Earlier semester', tone: 'info' },
  current: { label: 'Current semester', tone: 'success' },
  noFixedSemester: { label: 'No fixed semester', tone: 'neutral' },
  future: { label: 'Future semester', tone: 'warning' },
};

const groupsText = (offerings) =>
  offerings
    .map((offering) => offering.eligibleGroups.map((g) => `${g.major} ${g.semester}`).join(', ') || 'Any group')
    .join(' · ');

const COLUMNS = [
  { key: 'courseCode', header: 'Code', render: (row) => <span className="tabular">{row.courseCode}</span> },
  { key: 'courseName', header: 'Course' },
  { key: 'creditHours', header: 'Hours', numeric: true },
  { key: 'courseType', header: 'Type' },
  { key: 'recommendedSemester', header: 'Semester', render: (row) => row.recommendedSemester ?? '—' },
  {
    key: 'progression',
    header: 'Progression',
    render: (row) => {
      const p = PROGRESSION[row.progression] ?? { label: row.progression };
      return <StatusBadge status={p.label} tone={p.tone} testId="eligible-progression" />;
    },
  },
  { key: 'offerings', header: 'Published offerings (groups)', render: (row) => groupsText(row.offerings) },
];

// studentId: the university ID (e.g. 58-1001). The term comes from the term picker (?termId= in the URL).
export function EligibleCourses({ studentId, testId = 'eligible' }) {
  const [query] = useQueryState();
  const { termId } = query;
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!termId) return undefined; // the term picker puts its default into the URL first
    let cancelled = false;
    setResult(null);
    setError('');
    api
      .get(`/eligible-courses/${studentId}`, { termId })
      .then((data) => !cancelled && setResult(data))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [studentId, termId]);

  return (
    <div data-testid={testId}>
      <TermPicker label="Term to plan" testId={`${testId}-term`} />

      {error && (
        <p role="alert" className="notice notice-danger" data-testid={`${testId}-error`}>
          {error}
        </p>
      )}
      {!error && !result && <Spinner label="Loading eligible courses" />}

      {result && (
        <>
          <p className="muted" data-testid={`${testId}-summary`}>
            {result.courses.length} eligible {result.courses.length === 1 ? 'course' : 'courses'} in {result.term.name} for{' '}
            {result.student.fullName} (semester {result.student.currentSemester}). Mandatory courses are on the Mandatory
            candidates tab.
          </p>
          <DataTable
            columns={COLUMNS}
            rows={result.courses}
            rowKey="courseCode"
            emptyMessage="No other course is eligible in this term"
            caption="Eligible courses"
            testId={testId}
          />

          {result.excluded.length > 0 && (
            <details className="offering-warnings" data-testid={`${testId}-excluded`}>
              <summary>Not eligible ({result.excluded.length}): why each course is left out</summary>
              <ul>
                {result.excluded.map((course) => (
                  <li key={course.courseCode}>
                    <span className="tabular">{course.courseCode}</span> {course.courseName}: {course.reasons.join('; ')}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </div>
  );
}
