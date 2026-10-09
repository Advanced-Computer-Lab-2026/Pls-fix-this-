// Reqs 54-56: the advising student's own academic history and transcript (menu pages).
// The student only ever asks for their own ID, from the profile.
import { useSession } from '../../session/SessionContext.jsx';
import { AcademicHistory } from './AcademicHistory.jsx';
import { Transcript } from './Transcript.jsx';

function MyPage({ title, intro, testId, children }) {
  return (
    <div className="page" data-testid={testId}>
      <header className="page-header">
        <div>
          <h1>{title}</h1>
          <p>{intro}</p>
        </div>
      </header>
      <section className="panel">{children}</section>
    </div>
  );
}

export function MyAcademicHistoryPage() {
  const { profile } = useSession();
  return (
    <MyPage title="Academic history" intro="Completed, current and remaining courses." testId="my-history-page">
      <AcademicHistory studentId={profile.studentId} testId="my-history" />
    </MyPage>
  );
}

export function MyTranscriptPage() {
  const { profile } = useSession();
  return (
    <MyPage title="Transcript" intro="Your grades by academic year." testId="my-transcript-page">
      <Transcript studentId={profile.studentId} testId="my-transcript" />
    </MyPage>
  );
}
