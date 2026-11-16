// Reqs 54-56 for the advising student themself: their academic history and transcript
import { useSession } from '../../session/SessionContext.jsx';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { AcademicHistory } from './AcademicHistory.jsx';
import { Transcript } from './Transcript.jsx';
import '../schedule/schedule.css';
import './academic.css';

export function MyAcademicHistoryPage() {
  const { profile } = useSession();
  return (
    <>
      <PageHeader title="Academic history" subtitle="What you’ve passed, what you’re taking and what’s left." />
      <AcademicHistory studentId={profile?.studentId} />
    </>
  );
}

export function MyTranscriptPage() {
  const { profile } = useSession();
  return (
    <>
      <PageHeader title="Transcript" subtitle="Your grades, one academic year at a time." />
      <Transcript studentId={profile?.studentId} />
    </>
  );
}
