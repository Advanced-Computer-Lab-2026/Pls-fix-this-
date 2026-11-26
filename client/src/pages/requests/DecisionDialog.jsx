// Approve or reject a request with a note (mandatory removals, extra hours). Rejecting is shown as
// destructive; the note is required either way, so the student always learns why.
import { useState } from 'react';
import { Dialog, Field, Notice, TextArea } from '../../components/ui';

const TEXT = {
  Approved: { title: 'Approve the request', label: 'Approve' },
  Rejected: { title: 'Reject the request', label: 'Reject' },
};

// send({ decision, note }) -> promise; hint: what the decision does
export function DecisionDialog({ decision, hint, onClose, send, noteRequired = true, max = 1000 }) {
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    setSaving(true);
    setError('');
    try {
      await send({ decision, note: note.trim() });
    } catch (e) {
      setError(e.message);
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={Boolean(decision)}
      title={TEXT[decision]?.title ?? ''}
      description={hint}
      onClose={onClose}
      submitLabel={TEXT[decision]?.label}
      destructive={decision === 'Rejected'}
      onSubmit={submit}
      submitting={saving}
      submitDisabled={noteRequired && !note.trim()}
    >
      {error && <Notice tone="danger">{error}</Notice>}
      <Field label="Response note" optional={!noteRequired} hint={`The student sees it. ${note.length}/${max}`}>
        <TextArea value={note} maxLength={max} onChange={(e) => setNote(e.target.value)} rows={4} />
      </Field>
    </Dialog>
  );
}
