// Reqs 81, 82: the Advisor's or Coordinator's actions on an advising schedule, shown above it on the
// student's page.
// - req 81: process a Ready for Student Review schedule. The server refuses (409) while a slot-change
//   request is pending or an approval or payment choice is unresolved, and says which.
// - req 82: reopen a Processed schedule with a reason. It goes back to Draft and the student no
//   longer sees it until it is marked Ready for Student Review again (req 80).
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useSession } from '../../session/SessionContext.jsx';
import { Button, ConfirmDialog, useToast } from '../../components/ui';

const MAX_REASON_LENGTH = 500; // same as the server (reopenScheduleSchema)

// schedule: the view from GET /students/:studentId/schedule; onChanged gets the updated one
export function ScheduleActions({ schedule, onChanged }) {
  const { user } = useSession();
  const toast = useToast();
  const [dialog, setDialog] = useState(null); // 'process' | 'reopen' | null
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(''); // why processing was refused
  const [reopened, setReopened] = useState(null); // { reason, at } after a reopen in this visit

  const isStaff = user.role === 'advisor' || user.role === 'coordinator';
  const canProcess = schedule.status === 'Ready for Student Review';
  const canReopen = schedule.status === 'Processed';
  if (!isStaff || schedule.studentType !== 'advising' || (!canProcess && !canReopen && !reopened)) return null;

  function close() {
    setDialog(null);
    setReason('');
  }

  // req 81
  async function handleProcess() {
    setBusy(true);
    setBlocked('');
    try {
      const { schedule: updated } = await api.patch(`/schedules/${schedule.scheduleId}/process`);
      toast.success('Schedule processed');
      setReopened(null);
      onChanged(updated);
    } catch (err) {
      if (err.status === 409) setBlocked(err.message); // pending requests, unresolved approvals...
      else toast.error(err.message);
    } finally {
      setBusy(false);
      close();
    }
  }

  // req 82
  async function handleReopen() {
    setBusy(true);
    try {
      const { schedule: updated } = await api.patch(`/schedules/${schedule.scheduleId}/reopen`, { reason: reason.trim() });
      toast.success('Schedule reopened');
      setReopened({ reason: updated.reopenReason, at: updated.reopenedAt });
      onChanged(updated);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
      close();
    }
  }

  return (
    <div className="stack no-print" data-testid="schedule-actions">
      {reopened && (
        <p className="notice" data-testid="schedule-reopened">
          Reopened and back to Draft: “{reopened.reason}”. The student will see it again once it is marked Ready for
          Student Review.
        </p>
      )}
      {blocked && (
        <p role="alert" className="notice notice-danger" data-testid="schedule-process-blocked">
          It cannot be processed yet: {blocked}
        </p>
      )}

      <div className="row">
        {canProcess && (
          <Button onClick={() => setDialog('process')} testId="schedule-process">
            Process schedule
          </Button>
        )}
        {canReopen && (
          <Button variant="secondary" onClick={() => setDialog('reopen')} testId="schedule-reopen">
            Reopen schedule
          </Button>
        )}
      </div>

      <ConfirmDialog
        open={dialog === 'process'}
        title="Process this schedule?"
        message="This finalizes the schedule. The student can then view and download it, but can no longer request slot changes."
        confirmLabel="Process"
        loading={busy}
        onConfirm={handleProcess}
        onCancel={close}
        testId="process-schedule"
      />

      <ConfirmDialog
        open={dialog === 'reopen'}
        title="Reopen this schedule?"
        message={
          <div className="stack">
            <p>
              It goes back to Draft and is hidden from the student until it is completed and marked Ready for Student
              Review again.
            </p>
            <div className="field">
              <label htmlFor="reopen-reason" className="field-label">
                Reason (required)
              </label>
              <textarea
                id="reopen-reason"
                className="field-control"
                rows={3}
                maxLength={MAX_REASON_LENGTH}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                data-testid="reopen-reason"
              />
            </div>
          </div>
        }
        confirmLabel="Reopen"
        tone="danger"
        loading={busy}
        confirmDisabled={!reason.trim()}
        onConfirm={handleReopen}
        onCancel={close}
        testId="reopen-schedule"
      />
    </div>
  );
}
