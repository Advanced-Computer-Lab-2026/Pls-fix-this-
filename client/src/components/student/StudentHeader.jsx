// The facts every advising screen opens with: who the student is, where they stand, and where
// their schedule is stuck. Presentational: used on the advisor's details page and, later, on the
// academic pages and the coordinator's tabs.
import { StatusBadge } from '../ui';
import { standingLabel } from '../../pages/students/studentFormat.js';
import './StudentHeader.css';

const gpaText = (gpa) => (typeof gpa === 'number' ? gpa.toFixed(2) : null);

function factsOf(student, completedHours) {
  return [
    { key: 'studentId', label: 'Student ID', value: student.studentId },
    { key: 'gucEmail', label: 'GUC email', value: student.gucEmail },
    { key: 'major', label: 'Major', value: student.major },
    { key: 'currentSemester', label: 'Semester', value: student.currentSemester },
    { key: 'academicStanding', label: 'Standing', value: student.academicStanding && standingLabel(student.academicStanding) },
    { key: 'gpa', label: 'GPA', value: gpaText(student.gpa) },
    { key: 'completedHours', label: 'Completed hours', value: completedHours ?? student.completedHours },
    { key: 'assignedAdvisor', label: 'Assigned advisor', value: student.assignedAdvisor?.fullName },
    { key: 'workflowStatus', label: 'Workflow status', value: student.workflowStatus && <StatusBadge status={student.workflowStatus} /> },
    { key: 'blockingStep', label: 'Blocking step', value: student.blockingStep },
  ];
}

export function StudentHeader({ student, completedHours, testId = 'student-header' }) {
  return (
    <section className="student-header panel" data-testid={testId}>
      <h2 className="student-header-name" data-testid={`${testId}-name`}>
        {student.fullName}
      </h2>
      <dl className="student-header-facts">
        {factsOf(student, completedHours).map((fact) => (
          <div key={fact.key} className="student-header-fact">
            <dt>{fact.label}</dt>
            <dd data-testid={`${testId}-${fact.key}`}>{fact.value ?? '—'}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
