// Approve or reject a request with a note (mandatory removals, extra hours, exit exams), right on the
// request's page: the note, then Reject or Approve. Rejecting is shown as destructive; the note is
// required either way, so the student always learns why.
import { useState } from 'react';
import { Button, Field, Notice, TextArea } from '../../components/ui';

// send({ decision, note }) -> promise; hints: { Approved, Rejected }, what each decision does
export function DecisionForm({ hints = {}, send, noteRequired = true, max = 1000 }) {
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const missing = noteRequired && !note.trim();

  async function decide(decision) {
    setSaving(decision);
    setError('');
    try {
      await send({ decision, note: note.trim() });
    } catch (e) {
      setError(e.message);
      setSaving('');
    }
  }

  return (
    <div className="stack">
      {error && (
        <Notice tone="danger" title="The decision wasn’t saved">
          {error}
        </Notice>
      )}
      <Field label="Response note" optional={!noteRequired} hint={`The student sees it. ${note.length}/${max}`}>
        <TextArea value={note} maxLength={max} onChange={(e) => setNote(e.target.value)} rows={4} placeholder="Why you approve or reject the request" />
      </Field>
      <div className="inline">
        <Button variant="destructive" onClick={() => decide('Rejected')} loading={saving === 'Rejected'} disabled={missing || Boolean(saving)}>
          Reject
        </Button>
        <Button variant="success" onClick={() => decide('Approved')} loading={saving === 'Approved'} disabled={missing || Boolean(saving)}>
          Approve
        </Button>
      </div>
      {missing && <p className="text-footnote text-secondary">Write a response note to approve or reject.</p>}
      {(hints.Approved || hints.Rejected) && (
        <ul className="text-footnote text-secondary decision-hints">
          {hints.Approved && <li><strong>Approve:</strong> {hints.Approved}</li>}
          {hints.Rejected && <li><strong>Reject:</strong> {hints.Rejected}</li>}
        </ul>
      )}
    </div>
  );
}
