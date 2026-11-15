// Req 9: one student's details, opened from a row of the Students list.
// The coordinator can assign an advisor to an advising student (req 14); the administrator can
// activate or deactivate the account (req 10).
import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { Icon, Spinner, StatusBadge } from '../../components/ui';
import { useSession } from '../../session/SessionContext.jsx';
import { AssignAdvisorButton } from '../advisors/AssignAdvisorButton.jsx';
import { AccountStatusToggle } from '../accounts/AccountStatusToggle.jsx';
import { StudentSchedule } from '../schedule/ScheduleView.jsx';
import { AcademicHistory } from '../academic/AcademicHistory.jsx';
import { Transcript } from '../academic/Transcript.jsx';
import { StudentPreferences } from '../preferences/StudentPreferences.jsx';
import { MandatoryCandidates } from '../advising/MandatoryCandidates.jsx';
// Team 3, req 70
import { EligibleCourses } from '../eligibleCourses/EligibleCourses.jsx';
import { AdvisingSummary } from '../advising/AdvisingSummary.jsx';
// Team 4, reqs 62, 71-74, 80
import { DraftScheduleTab } from '../advisingDraft/DraftScheduleTab.jsx';
import { accountLabel, formatDateTime, standingLabel, studentTypeLabel } from './studentFormat.js';
import './students.css';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'schedule', label: 'Schedule' }, // Team 4, req 31
  { id: 'advising', label: 'Advising info' },
  { id: 'history', label: 'History' },
];

// Team 5 (reqs 54-61): the coordinator also sees an advising student's academic record and
// preferences. Administrators do not: the server refuses them these endpoints.
const ADVISING_TABS = [
  { id: 'academicHistory', label: 'Academic history' },
  { id: 'transcript', label: 'Transcript' },
  { id: 'preferences', label: 'Preferences' },
  { id: 'mandatory', label: 'Mandatory candidates' },
  { id: 'eligible', label: 'Eligible courses' }, // Team 3, req 70
  { id: 'draft', label: 'Draft schedule' }, // Team 4, reqs 62, 71-74, 80
];
// Team 5 (req 59): the advising summary, for the coordinator and the administrator alike
const ADVISING_SUMMARY_TAB = { id: 'advisingSummary', label: 'Advising summary' };

function advisingTabsFor(role) {
  if (role === 'coordinator') return [ADVISING_SUMMARY_TAB, ...ADVISING_TABS];
  if (role === 'administrator') return [ADVISING_SUMMARY_TAB];
  return [];
}

function fieldsOf(student) {
  return [
    { key: 'fullName', label: 'Full name', value: student.fullName },
    { key: 'gucEmail', label: 'GUC email', value: student.gucEmail },
    { key: 'studentId', label: 'Student ID', value: student.studentId },
    { key: 'studentType', label: 'Student type', value: studentTypeLabel(student.studentType) },
    { key: 'major', label: 'Major', value: student.major },
    { key: 'currentSemester', label: 'Current semester', value: student.currentSemester },
    { key: 'academicStanding', label: 'Academic standing', value: standingLabel(student.academicStanding) },
    {
      key: 'assignedAdvisor',
      label: 'Assigned advisor',
      value: student.assignedAdvisor ? (
        <>
          {student.assignedAdvisor.fullName}
          <span className="muted"> · {student.assignedAdvisor.gucEmail}</span>
        </>
      ) : (
        '—'
      ),
    },
    { key: 'workflowStatus', label: 'Workflow status', value: <StatusBadge status={student.workflowStatus} /> },
    { key: 'blockingStep', label: 'Blocking step', value: student.blockingStep },
    {
      key: 'accountStatus',
      label: 'Account status',
      value: <StatusBadge status={accountLabel(student.accountStatus)} />,
    },
    { key: 'lastUpdate', label: 'Last update', value: formatDateTime(student.lastUpdate) },
    { key: 'createdAt', label: 'Created', value: formatDateTime(student.createdAt) },
    { key: 'updatedAt', label: 'Updated', value: formatDateTime(student.updatedAt) },
  ];
}

export function StudentDetailsPage() {
  const { id } = useParams();
  const { user } = useSession();
  const location = useLocation();
  const [student, setStudent] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('overview');

  // Back returns to the list with the search and filters it was opened from. Read once: the
  // Preferences tab's term picker rewrites the URL, which drops the router state.
  const [backTo] = useState(() => `/students${location.state?.fromList ?? ''}`);

  // quiet: reload after a change without blanking the page
  const load = useCallback(
    async ({ quiet = false } = {}) => {
      if (!quiet) setStudent(null);
      setError('');
      try {
        const { data } = await api.get(`/students/${id}`);
        setStudent(data);
      } catch (err) {
        setError(err.status === 404 || err.status === 400 ? 'Student not found' : err.message);
      }
    },
    [id]
  );

  useEffect(() => {
    load();
  }, [load]);

  const backLink = (
    <Link to={backTo} className="student-back" data-testid="student-back">
      <Icon name="chevronLeft" size={16} />
      Students
    </Link>
  );

  if (error) {
    return (
      <div className="page" data-testid="student-page">
        {backLink}
        <p role="alert" className="students-error" data-testid="student-error">
          {error}
        </p>
      </div>
    );
  }

  if (!student) return <Spinner fullPage label="Loading student" />;

  const tabs = student.studentType === 'advising' ? [...TABS, ...advisingTabsFor(user.role)] : TABS;

  return (
    <div className="page" data-testid="student-page">
      {backLink}
      <header className="page-header">
        <div>
          <h1 data-testid="student-name">{student.fullName}</h1>
          <p>
            {student.studentId} · {studentTypeLabel(student.studentType)} student
          </p>
        </div>
        <div className="row" data-testid="student-actions">
          {user.role === 'coordinator' && student.studentType === 'advising' && (
            <AssignAdvisorButton student={student} onAssigned={() => load({ quiet: true })} />
          )}
          {user.role === 'administrator' && (
            <AccountStatusToggle
              account={{ id: student.id, fullName: student.fullName, isActive: student.accountStatus === 'active' }}
              onChange={() => load({ quiet: true })}
              testId="student-account-toggle"
            />
          )}
        </div>
      </header>

      <div className="student-tabs" role="tablist" aria-label="Student sections">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`student-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`student-panel-${t.id}`}
            className="student-tab"
            onClick={() => setTab(t.id)}
            data-testid={`student-tab-${t.id}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <section
        className="panel"
        role="tabpanel"
        id={`student-panel-${tab}`}
        aria-labelledby={`student-tab-${tab}`}
        data-testid={`student-panel-${tab}`}
      >
        {tab === 'overview' ? (
          <dl className="student-fields">
            {fieldsOf(student).map((field) => (
              <div key={field.key} className="student-field" data-testid={`student-field-${field.key}`}>
                <dt>{field.label}</dt>
                <dd>{field.value ?? '—'}</dd>
              </div>
            ))}
          </dl>
        ) : tab === 'schedule' ? (
          <StudentSchedule studentId={student.id} />
        ) : tab === 'advisingSummary' ? (
          <AdvisingSummary studentId={student.studentId} />
        ) : tab === 'academicHistory' ? (
          <AcademicHistory studentId={student.studentId} />
        ) : tab === 'transcript' ? (
          <Transcript studentId={student.studentId} />
        ) : tab === 'preferences' ? (
          <StudentPreferences studentId={student.studentId} />
        ) : tab === 'mandatory' ? (
          <MandatoryCandidates studentId={student.studentId} />
        ) : tab === 'eligible' ? (
          <EligibleCourses studentId={student.studentId} />
        ) : tab === 'draft' ? (
          <DraftScheduleTab student={student} />
        ) : (
          <p className="muted">This section arrives in Sprint 2.</p>
        )}
      </section>
    </div>
  );
}
