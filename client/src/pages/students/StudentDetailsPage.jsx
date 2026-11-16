// Req 9 and the coordinator's advising tools: one student, in the shared staff workspace. A
// coordinator can (re)assign an advising student's advisor here (req 14).
import { useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useSession } from '../../session/SessionContext.jsx';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, Button, Dialog, Field, Notice, Select, Skeleton, useToast } from '../../components/ui';
import { StudentWorkspace } from '../advising/StudentWorkspace.jsx';
import { studentTypeLabel } from './studentFormat.js';

export function StudentDetailsPage() {
  const { id } = useParams();
  const location = useLocation();
  const { user } = useSession();
  const toast = useToast();
  const { data: student, error, setData } = useLoad(() => api.get(`/students/${id}`).then((d) => d.data), [id]);
  const [assigning, setAssigning] = useState(false);
  const back = { to: `/students${location.state?.fromList ?? ''}`, label: 'Students' };

  if (error) {
    return (
      <>
        <PageHeader title="Student" back={back} />
        <Notice tone="danger" title={error.status === 404 ? 'Student not found' : 'Couldn’t load this student'}>
          {error.message}
        </Notice>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={student?.fullName ?? 'Student'}
        subtitle={student && `${student.studentId} · ${student.major} semester ${student.currentSemester}`}
        back={back}
        actions={
          student && (
            <>
              <Badge tone={student.studentType === 'advising' ? 'accent' : 'neutral'}>{studentTypeLabel(student.studentType)}</Badge>
              {student.accountStatus === 'inactive' && <Badge tone="danger">Inactive</Badge>}
              {user.role === 'coordinator' && student.studentType === 'advising' && (
                <Button icon="advisor" onClick={() => setAssigning(true)}>
                  {student.assignedAdvisor ? 'Change advisor' : 'Assign advisor'}
                </Button>
              )}
            </>
          )
        }
      />
      {!student ? <Skeleton width="100%" height="20rem" radius="var(--radius-lg)" /> : <StudentWorkspace student={student} />}
      {assigning && (
        <AssignAdvisorDialog
          student={student}
          onClose={() => setAssigning(false)}
          onDone={(assigned) => {
            setAssigning(false);
            setData((s) => ({ ...s, assignedAdvisor: assigned.assignedAdvisor }));
            toast.success(`${assigned.assignedAdvisor.fullName} now advises ${student.fullName}`);
          }}
        />
      )}
    </>
  );
}

// Req 14: pick an advisor in the advising system; the student's records stay as they are
export function AssignAdvisorDialog({ student, onClose, onDone }) {
  const { data: advisors } = useLoad(() => api.get('/advisors').then((d) => d.data), []);
  const [advisorId, setAdvisorId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const current = student.assignedAdvisor?.id;

  async function save() {
    setSaving(true);
    setError('');
    try {
      const { data } = await api.put(`/advisors/students/${student.id}`, { advisorId });
      onDone(data);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title={`Advisor for ${student.fullName}`}
      description="Their schedule, requests and plans stay as they are."
      onClose={onClose}
      submitLabel="Assign"
      onSubmit={save}
      submitting={saving}
      submitDisabled={!advisorId || advisorId === String(current)}
    >
      {error && <Notice tone="danger">{error}</Notice>}
      <Field label="Advisor">
        <Select value={advisorId} onChange={(e) => setAdvisorId(e.target.value)}>
          <option value="">{advisors ? 'Choose an advisor…' : 'Loading…'}</option>
          {(advisors ?? [])
            .filter((a) => a.accountStatus === 'active')
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.fullName} · {a.assignedStudentCount} students{String(a.id) === String(current) ? ' (current)' : ''}
              </option>
            ))}
        </Select>
      </Field>
    </Dialog>
  );
}
