// Req 70: the other courses (besides req 61's mandatory candidates) an advising student is eligible
// to take in the chosen term. For the advisor's and coordinator's student pages. The server decides
// eligibility; this shows the list in its order (earlier and current semesters first, future last)
// and, folded away, every other course with the reasons it is left out.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { Button, DataTable, Field, Spinner, StatusBadge } from '../../components/ui';
import { TermPicker } from '../../components/schedule/TermPicker.jsx';
// Req 75: a chosen course's slots
import { CourseSlots } from './CourseSlots.jsx';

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
  const [chosen, setChosen] = useState(''); // req 75: the course whose slots are shown
  const [picked, setPicked] = useState(''); // the course chosen in the dropdown
  // Req 61's mandatory candidates that have a published offering in the term (null while loading)
  const [mandatoryOffered, setMandatoryOffered] = useState(null);

  useEffect(() => {
    if (!termId) return undefined; // the term picker puts its default into the URL first
    let cancelled = false;
    setResult(null);
    setError('');
    setChosen('');
    setPicked('');
    setMandatoryOffered(null);
    api
      .get(`/eligible-courses/${studentId}`, { termId })
      .then((data) => !cancelled && setResult(data))
      .catch((err) => !cancelled && setError(err.message));

    // Mandatory candidates are not in the eligible list (they are chosen from req 61's list); only
    // the ones offered in this term can be scheduled, so each is checked with req 75's slots view
    api
      .get(`/advising/students/${studentId}/mandatory-candidates`)
      .then(({ mandatoryCandidates = [] }) =>
        Promise.all(
          mandatoryCandidates.map((candidate) =>
            api
              .get(`/eligible-courses/${studentId}/slots`, { termId, courseCode: candidate.courseCode })
              .then((slots) => (slots.offerings.length ? candidate : null))
              .catch(() => null)
          )
        )
      )
      .then((offered) => !cancelled && setMandatoryOffered(offered.filter(Boolean)))
      .catch(() => !cancelled && setMandatoryOffered([]));
    return () => {
      cancelled = true;
    };
  }, [studentId, termId]);

  // Only courses the student may be scheduled in: the eligible ones (req 70) and the mandatory
  // candidates offered in this term (req 61)
  const courseOptions = [
    ...(result?.courses ?? []).map((c) => ({ value: c.courseCode, label: `${c.courseCode} ${c.courseName}` })),
    ...(mandatoryOffered ?? []).map((c) => ({ value: c.courseCode, label: `${c.courseCode} ${c.courseName} (mandatory)` })),
  ];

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
            onRowClick={(row) => setChosen(row.courseCode)}
            emptyMessage="No other course is eligible in this term"
            caption="Eligible courses"
            testId={testId}
          />

          {/* Req 75: pick a course (click a row above, or choose an eligible or mandatory one here) to see its slots */}
          <form
            className="row"
            onSubmit={(event) => {
              event.preventDefault();
              if (picked) setChosen(picked);
            }}
          >
            <Field
              as="select"
              label="Show the slots of course"
              options={[
                {
                  value: '',
                  label:
                    mandatoryOffered === null
                      ? 'Loading courses…'
                      : courseOptions.length
                        ? 'Choose an eligible or mandatory course'
                        : 'No eligible or mandatory course is offered in this term',
                },
                ...courseOptions,
              ]}
              value={picked}
              disabled={!courseOptions.length}
              onChange={(event) => setPicked(event.target.value)}
              testId={`${testId}-slots-code`}
            />
            <Button type="submit" variant="secondary" disabled={!picked} testId={`${testId}-slots-show`}>
              Show slots
            </Button>
          </form>
          {chosen && (
            <CourseSlots studentId={studentId} termId={termId} courseCode={chosen} onClose={() => setChosen('')} />
          )}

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
