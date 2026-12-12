// Req 53 and the advisor's advising tools: one advising student in the shared staff workspace
// (overview, draft schedule, records, preferences, mandatory courses, extra hours)
import { useLocation, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useSession } from '../../session/SessionContext.jsx';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, Notice, Skeleton } from '../../components/ui';
import { StudentWorkspace } from './StudentWorkspace.jsx';
import { MessageButton } from '../messages/MessageButton.jsx';

export function AdvisingDetailsPage() {
  const { studentId } = useParams();
  const location = useLocation();
  const { user } = useSession();
  const { data: student, error } = useLoad(
    () => api.get(`/advising/students/${studentId}`).then((d) => ({ ...d.student, studentType: 'advising' })),
    [studentId]
  );
  // Opened from the Graduation plans list (a draft or rejected plan to edit): back goes there
  const back = location.state?.fromGraduationPlans != null
    ? { to: `/graduation-plans${location.state.fromGraduationPlans}`, label: 'Graduation plans' }
    : { to: `/advising${location.state?.fromList ?? ''}`, label: 'Advising students' };
  const mine = student?.assignedAdvisor && student.assignedAdvisor.gucEmail === user.email;
  // Sprint 3: the viewer's own student, covered by another advisor while the viewer is on sick leave
  // (read-only for the viewer until they are back)
  const coveredForMe = student?.coveringFor?.coverFor?.gucEmail === user.email;
  const until = student?.coveringFor?.until ? ` until ${formatDate(student.coveringFor.until)}` : '';

  if (error) {
    return (
      <>
        <PageHeader title="Advising student" back={back} />
        <Notice tone="danger" title={error.status === 404 ? 'Student not found' : 'Couldn’t load this student'}>
          {error.message}
        </Notice>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={student?.fullName ?? 'Advising student'}
        subtitle={student && `${student.studentId} · ${student.major} semester ${student.currentSemester}`}
        back={back}
        actions={
          student &&
          (coveredForMe ? (
            <Badge tone="warning">Your student · view only</Badge>
          ) : (
            <>
              <Badge tone={mine ? 'accent' : 'neutral'}>{mine ? 'Your student' : `Advisor: ${student.assignedAdvisor?.fullName ?? 'none'}`}</Badge>
              {/* Advisor chat: only with your own current student */}
              {mine && <MessageButton studentId={student.studentId} size="md" />}
            </>
          ))
        }
      />
      <div className="stack">
        {coveredForMe && (
          <Notice tone="info" title={`${student.assignedAdvisor?.fullName ?? 'Another advisor'} is covering ${student.fullName}${until}`}>
            You are on sick leave, so you can read everything here but not change it. They are your student again when your leave ends.
          </Notice>
        )}
        {!student ? <Skeleton width="100%" height="20rem" radius="var(--radius-lg)" /> : <StudentWorkspace student={student} />}
      </div>
    </>
  );
}
