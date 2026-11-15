// Req 53: one advising student's details, opened from a row of the Advising students list.
// The hub for the advising features: each tab is one feature, so later steps add tabs here.
import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { Icon, Spinner } from '../../components/ui';
import { StudentHeader } from '../../components/student/StudentHeader.jsx';
import { AcademicHistory } from '../academic/AcademicHistory.jsx';
import { Transcript } from '../academic/Transcript.jsx';
import { StudentPreferences } from '../preferences/StudentPreferences.jsx';
import { StudentSchedule } from '../schedule/ScheduleView.jsx';
import { MandatoryCandidates } from './MandatoryCandidates.jsx';
// Team 3, req 70
import { EligibleCourses } from '../eligibleCourses/EligibleCourses.jsx';
import { AdvisingSummary } from './AdvisingSummary.jsx';
// Team 4, reqs 62, 71-74, 80
import { DraftScheduleTab } from '../advisingDraft/DraftScheduleTab.jsx';
import '../students/students.css';
import './advising.css';

// render: the tab's content for a student. Sprint 2 tabs (draft schedule, requests) join here.
const TABS = [
  { id: 'summary', label: 'Advising summary', render: (s) => <AdvisingSummary studentId={s.studentId} /> }, // req 59
  { id: 'history', label: 'Academic history', render: (s) => <AcademicHistory studentId={s.studentId} summary={false} /> }, // req 54
  { id: 'transcript', label: 'Transcript', render: (s) => <Transcript studentId={s.studentId} /> }, // reqs 55, 56
  { id: 'preferences', label: 'Preferences', render: (s) => <StudentPreferences studentId={s.studentId} /> }, // req 58
  { id: 'mandatory', label: 'Mandatory candidates', render: (s) => <MandatoryCandidates studentId={s.studentId} /> }, // req 61
  { id: 'eligible', label: 'Eligible courses', render: (s) => <EligibleCourses studentId={s.studentId} /> }, // req 70
  // Team 4, reqs 62, 71-74, 80: build the student's draft schedule
  { id: 'draft', label: 'Draft schedule', render: (s) => <DraftScheduleTab student={s} /> },
  // Team 4's schedule route takes the database id, not the university ID
  { id: 'schedule', label: 'Schedule', render: (s) => <StudentSchedule studentId={s.id} /> }, // req 31
];

export function AdvisingDetailsPage() {
  const { studentId } = useParams();
  const location = useLocation();
  const [student, setStudent] = useState(null);
  const [completedHours, setCompletedHours] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState(TABS[0].id);

  // Back returns to the list with the search and filters it was opened from. Read once: the
  // Preferences tab's term picker rewrites the URL, which drops the router state.
  const [backTo] = useState(() => `/advising${location.state?.fromList ?? ''}`);

  useEffect(() => {
    let cancelled = false;
    setStudent(null);
    setCompletedHours(null);
    setError('');
    api
      .get(`/advising/students/${studentId}`)
      .then((data) => !cancelled && setStudent(data.student))
      .catch(
        (err) =>
          !cancelled && setError(err.status === 404 || err.status === 400 ? 'Advising student not found' : err.message)
      );
    // Completed hours come from the academic history; without a record the header shows "—"
    api
      .get(`/academic-records/${studentId}/history`)
      .then((data) => !cancelled && setCompletedHours(data.student?.completedHours ?? null))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [studentId]);

  const backLink = (
    <Link to={backTo} className="student-back" data-testid="advising-back">
      <Icon name="chevronLeft" size={16} />
      Advising students
    </Link>
  );

  if (error) {
    return (
      <div className="page" data-testid="advising-details">
        {backLink}
        <p role="alert" className="advising-error" data-testid="advising-details-error">
          {error}
        </p>
      </div>
    );
  }

  if (!student) return <Spinner fullPage label="Loading student" />;

  return (
    <div className="page" data-testid="advising-details">
      {backLink}
      <StudentHeader student={student} completedHours={completedHours} testId="advising-header" />

      <div className="student-tabs" role="tablist" aria-label="Advising sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`advising-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`advising-panel-${t.id}`}
            className="student-tab"
            onClick={() => setTab(t.id)}
            data-testid={`advising-tab-${t.id}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <section
        className="panel"
        role="tabpanel"
        id={`advising-panel-${tab}`}
        aria-labelledby={`advising-tab-${tab}`}
        data-testid={`advising-panel-${tab}`}
      >
        {TABS.find((t) => t.id === tab).render(student)}
      </section>
    </div>
  );
}
