// Reqs 54-56: the advising student's own academic history and transcript (menu pages).
// The student only ever asks for their own ID, from the profile.
// Both use the card layouts of their components (tiles, columns, term cards); the cards carry
// their own surfaces, so the page does not wrap them in a panel.
import { useSession } from '../../session/SessionContext.jsx';
import { AcademicHistory } from './AcademicHistory.jsx';
import { Transcript } from './Transcript.jsx';

function MyPage({ title, intro, testId, children }) {
  const { profile } = useSession();
  return (
    <div className="page" data-testid={testId}>
      <header className="page-header">
        <div>
          <p className="page-eyebrow">
            {profile.fullName} · <span className="tabular">{profile.studentId}</span>
            {profile.major ? ` · ${profile.major}` : ''}
          </p>
          <h1>{title}</h1>
          <p>{intro}</p>
        </div>
      </header>
      {children}
    </div>
  );
}

export function MyAcademicHistoryPage() {
  const { profile } = useSession();
  return (
    <MyPage title="Academic history" intro="Completed, current and remaining courses." testId="my-history-page">
      <AcademicHistory studentId={profile.studentId} layout="cards" testId="my-history" />
    </MyPage>
  );
}

export function MyTranscriptPage() {
  const { profile } = useSession();
  return (
    <MyPage title="Transcript" intro="Your grades by academic year." testId="my-transcript-page">
      <Transcript studentId={profile.studentId} layout="cards" testId="my-transcript" />
    </MyPage>
  );
}
