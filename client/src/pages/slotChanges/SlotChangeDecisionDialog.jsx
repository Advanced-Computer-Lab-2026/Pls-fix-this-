// Req 48: approve a slot-change request with the chosen replacement slot, or reject it, with an
// optional note the student sees. The server checks again that the slot is still free and fits.
import { useEffect, useId, useState } from 'react';
import { api } from '../../lib/api.js';
import { ConfirmDialog } from '../../components/ui';

const NOTE_MAX = 500;
const DAY_NAMES = { Sat: 'Saturday', Sun: 'Sunday', Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday' };

// deciding: { decision: 'Approved' | 'Rejected', slot? } or null; onDecided(request) gets the answered request
export function SlotChangeDecisionDialog({ requestId, deciding, onClose, onDecided }) {
  const noteId = useId();
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const approving = deciding?.decision === 'Approved';
  const slot = deciding?.slot;

  // A fresh dialog each time it opens
  useEffect(() => {
    setNote('');
    setError('');
  }, [deciding]);

  async function submit() {
    setSaving(true);
    setError('');
    try {
      const { request } = await api.patch(`/slot-change-requests/${requestId}/decision`, {
        decision: deciding.decision,
        ...(approving ? { approvedSlotId: slot.slotId } : {}),
        responseNote: note.trim(),
      });
      onDecided(request);
    } catch (err) {
      // e.g. 409: someone took the last seat or answered the request meanwhile
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <ConfirmDialog
      open={Boolean(deciding)}
      title={approving ? `Approve ${slot?.type} ${slot?.groupNumber}?` : 'Reject the request?'}
      tone={approving ? 'primary' : 'danger'}
      confirmLabel={approving ? 'Approve and move the student' : 'Reject'}
      loading={saving}
      onConfirm={submit}
      onCancel={onClose}
      testId="slot-decision"
      message={
        <div className="stack">
          <p>
            {approving
              ? `The student moves to ${slot.type} ${slot.groupNumber} on ${DAY_NAMES[slot.day] ?? slot.day} ${slot.startTime}-${slot.endTime} (room ${slot.room}). Their old seat is freed and the new one taken at once. The schedule stays Ready for Student Review.`
              : 'The student keeps their current slot.'}
          </p>
          <div className="field">
            <label htmlFor={noteId} className="field-label">
              Note to the student <span className="muted">(optional)</span>
            </label>
            <textarea
              id={noteId}
              className="field-control"
              rows={3}
              value={note}
              maxLength={NOTE_MAX}
              onChange={(event) => setNote(event.target.value)}
              data-testid="slot-decision-note"
            />
            <span className="field-hint">
              {note.length}/{NOTE_MAX}
            </span>
          </div>
          {error && (
            <p role="alert" className="notice notice-danger" data-testid="slot-decision-error">
              {error}
            </p>
          )}
        </div>
      }
    />
  );
}
