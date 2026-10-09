// Req 14: the coordinator assigns (or reassigns) an advisor to an advising student.
// The choices are the advisors in the advising system; the current one is preselected.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { Button, ConfirmDialog, Field, useToast } from '../../components/ui';

export function AssignAdvisorButton({ student, onAssigned }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [advisors, setAdvisors] = useState(null);
  const [advisorId, setAdvisorId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const current = student.assignedAdvisor;
  const verb = current ? 'Reassign advisor' : 'Assign advisor';

  // The advisor list is loaded the first time the dialog opens
  useEffect(() => {
    if (!open || advisors) return;
    api
      .get('/students/filter-options')
      .then(({ data }) => setAdvisors(data.advisors ?? []))
      .catch((err) => setError(err.message));
  }, [open, advisors]);

  function openDialog() {
    setAdvisorId(current ? String(current.id) : '');
    setError('');
    setOpen(true);
  }

  async function handleConfirm() {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.put(`/advisors/students/${student.id}`, { advisorId });
      toast.success(`${data.assignedAdvisor.fullName} is now ${student.fullName}'s advisor`);
      setOpen(false);
      onAssigned();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const options = [
    { value: '', label: advisors ? 'Choose an advisor' : 'Loading advisors…' },
    ...(advisors ?? []).map((a) => ({ value: String(a.id), label: `${a.fullName} (${a.gucEmail})` })),
  ];
  const unchanged = current && String(current.id) === advisorId;

  return (
    <>
      <Button onClick={openDialog} testId="student-assign">
        {verb}
      </Button>
      <ConfirmDialog
        open={open}
        title={`${verb} for ${student.fullName}`}
        message={
          <div className="stack">
            <p>
              {current
                ? `Currently advised by ${current.fullName}. Their advising history is kept.`
                : 'This student has no advisor yet.'}
            </p>
            <Field
              label="Advisor"
              as="select"
              options={options}
              value={advisorId}
              onChange={(e) => setAdvisorId(e.target.value)}
              disabled={!advisors}
              testId="student-assign-select"
            />
            {error && (
              <p role="alert" className="notice notice-danger" data-testid="student-assign-error">
                {error}
              </p>
            )}
          </div>
        }
        confirmLabel={current ? 'Reassign' : 'Assign'}
        confirmDisabled={!advisorId || unchanged}
        loading={busy}
        onConfirm={handleConfirm}
        onCancel={() => setOpen(false)}
        testId="student-assign-dialog"
      />
    </>
  );
}
