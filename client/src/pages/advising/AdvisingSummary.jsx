// Req 59: an advising student's advising reasons, credit-hour allowance, schedule status and
// bachelor-project eligibility. A tab for the Advisor (advising details) and for the Coordinator
// and Administrator (Team 2's student details). Everything shown is worked out by the server.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { Spinner, StatusBadge } from '../../components/ui';
import { reasonLabel, standingLabel } from './advisingFormat.js';
// The fact grid is shared with StudentHeader; imported here too because Team 2's page has no header
import '../../components/student/StudentHeader.css';
import './advising.css';

function CourseList({ title, courses, testId }) {
  if (!courses.length) return null;
  return (
    <div className="advising-summary-courses" data-testid={testId}>
      <h4>{title}</h4>
      <ul>
        {courses.map((course) => (
          <li key={course.courseCode}>
            <span className="advising-summary-code">{course.courseCode}</span> {course.courseName}
            <span className="muted"> · {course.creditHours} hours</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Fact({ label, value, testId }) {
  return (
    <div className="student-header-fact">
      <dt>{label}</dt>
      <dd data-testid={testId}>{value ?? '—'}</dd>
    </div>
  );
}

export function AdvisingSummary({ studentId, testId = 'advising-summary' }) {
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setSummary(null);
    setError('');
    api
      .get(`/advising/students/${studentId}/summary`)
      .then((data) => !cancelled && setSummary(data.advisingSummary))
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
  if (!summary) return <Spinner label="Loading advising summary" />;

  const { advisingReasons, allowance, workflowStatus, blockingStep, bachelorEligibility } = summary;
  const onProbation = allowance.academicStanding === 'probation';

  return (
    <div className="advising-summary" data-testid={testId}>
      <section className="advising-summary-block" aria-labelledby={`${testId}-reasons`}>
        <h3 id={`${testId}-reasons`}>Advising reasons</h3>
        {advisingReasons.length ? (
          <ul className="advising-summary-tags" data-testid={`${testId}-reasons-list`}>
            {advisingReasons.map((reason) => (
              <li key={reason}>
                <StatusBadge status={reasonLabel(reason)} tone="neutral" />
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No advising reason recorded</p>
        )}
      </section>

      <section className="advising-summary-block" aria-labelledby={`${testId}-allowance`}>
        <h3 id={`${testId}-allowance`}>Credit-hour allowance</h3>
        <dl className="student-header-facts">
          <Fact label="Allowed hours" value={allowance.allowedHours} testId={`${testId}-allowed`} />
          <Fact label="Standard hours" value={allowance.standardHours} testId={`${testId}-standard`} />
          <Fact label="Semester" value={allowance.currentSemester} />
          <Fact label="Standing" value={standingLabel(allowance.academicStanding)} />
          <Fact
            label="Extra hours"
            value={allowance.canIncrease ? 'Can be requested' : 'Not allowed'}
            testId={`${testId}-increase`}
          />
        </dl>
        {onProbation && (
          <p className="advising-summary-warning" data-testid={`${testId}-probation`}>
            On probation: 25% fewer hours than the standard allowance (rounded up), and no increase is possible.
          </p>
        )}
      </section>

      <section className="advising-summary-block" aria-labelledby={`${testId}-status`}>
        <h3 id={`${testId}-status`}>Schedule status</h3>
        <dl className="student-header-facts">
          <Fact label="Status" value={<StatusBadge status={workflowStatus} />} testId={`${testId}-workflow`} />
          <Fact label="Blocking step" value={blockingStep} />
        </dl>
      </section>

      <section className="advising-summary-block" aria-labelledby={`${testId}-bachelor`}>
        <h3 id={`${testId}-bachelor`}>Bachelor-project eligibility</h3>
        <p data-testid={`${testId}-eligibility`}>
          <StatusBadge
            status={bachelorEligibility.eligible ? 'Eligible' : 'Not eligible'}
            tone={bachelorEligibility.eligible ? 'success' : 'danger'}
          />
        </p>
        <p className="muted advising-summary-note">
          Requires every course from semesters 1-6 and every English course, including RPW. Up to two failed
          courses from semesters 1-6 are allowed; an absence (FA) is not.
        </p>
        <CourseList
          title="Failed courses (semesters 1-6)"
          courses={bachelorEligibility.failedCourses}
          testId={`${testId}-failed`}
        />
        <CourseList
          title="Not completed (semesters 1-6)"
          courses={bachelorEligibility.incompleteCourses}
          testId={`${testId}-incomplete`}
        />
        <CourseList
          title="English courses not completed"
          courses={bachelorEligibility.missingEnglish}
          testId={`${testId}-english`}
        />
      </section>
    </div>
  );
}
