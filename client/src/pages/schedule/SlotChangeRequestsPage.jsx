// Reqs 40-42: an advising student's slot-change requests.
// - req 40: while the completed schedule is Ready for Student Review (and before the advising
//   deadline, checked by the server), ask to change one lecture, tutorial or lab slot, with an
//   optional preference note. The student never changes the slot; an Advisor or Coordinator answers.
// - req 41: my requests, their statuses and the Advisor's or Coordinator's response
// - req 42: withdraw a Pending request
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { Button, ConfirmDialog, Field, Spinner, StatusBadge, useToast } from '../../components/ui';
import './schedule.css';

// Same limit as the server (slot-changes.rules.js MAX_NOTE_LENGTH)
const MAX_NOTE_LENGTH = 500;

// Statuses (server: slot-changes.rules.js) -> badge colour
const TONES = { Pending: 'warning', Approved: 'success', Rejected: 'danger', Withdrawn: 'neutral' };

// "Tutorial 3 · Sun 10:00–11:30 · C7.201"
function slotText(slot) {
  if (!slot || slot.removed) return 'a slot that no longer exists';
  return [`${slot.type} ${slot.groupNumber}`, `${slot.day} ${slot.startTime}–${slot.endTime}`, slot.room]
    .filter(Boolean)
    .join(' · ');
}

// The options of the slot picker: every slot of my schedule without a pending request
function slotOptions(slots, pendingSlotIds) {
  const free = slots.filter((slot) => !pendingSlotIds.has(String(slot.slotId)));
  return [
    { value: '', label: free.length ? 'Choose a slot' : 'Every slot already has a pending request' },
    ...free.map((slot) => ({ value: slot.slotId, label: `${slot.courseCode} ${slot.courseName} — ${slotText(slot)}` })),
  ];
}

export function SlotChangeRequestsPage() {
  const toast = useToast();
  const [schedule, setSchedule] = useState(null);
  const [noSchedule, setNoSchedule] = useState(false);
  const [requests, setRequests] = useState(null);
  const [error, setError] = useState('');
  const [slotId, setSlotId] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [withdrawing, setWithdrawing] = useState(null); // the request being confirmed
  const [busy, setBusy] = useState(false);

  const loadRequests = useCallback(
    () =>
      api
        .get('/slot-change-requests/me')
        .then((data) => setRequests(data.requests))
        .catch((err) => setError(err.message)),
    []
  );

  useEffect(() => {
    let cancelled = false;
    // the latest schedule; 403/404 while it is still a draft the student may not see
    api
      .get('/schedules/me')
      .then((data) => !cancelled && setSchedule(data.schedule))
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 403 || err.status === 404) setNoSchedule(true);
        else setError(err.message);
      });
    loadRequests();
    return () => {
      cancelled = true;
    };
  }, [loadRequests]);

  const canRequest = schedule?.status === 'Ready for Student Review';
  const pendingSlotIds = new Set(
    (requests ?? []).filter((r) => r.status === 'Pending').map((r) => String(r.currentSlot.slotId))
  );

  // req 40
  async function submitRequest(event) {
    event.preventDefault();
    setSubmitting(true);
    try {
      await api.post('/slot-change-requests', { slotId, preferenceNote: note.trim() });
      toast.success('Slot-change request sent to your advisor');
      setSlotId('');
      setNote('');
      await loadRequests();
    } catch (err) {
      toast.error(err.message); // e.g. 403 after the advising deadline, 409 already pending
    } finally {
      setSubmitting(false);
    }
  }

  // req 42
  async function confirmWithdraw() {
    setBusy(true);
    try {
      await api.patch(`/slot-change-requests/${withdrawing.requestId}/withdraw`);
      toast.success('Request withdrawn');
    } catch (err) {
      toast.error(err.message); // 409: answered meanwhile
    } finally {
      setBusy(false);
      setWithdrawing(null);
      loadRequests();
    }
  }

  return (
    <div className="page" data-testid="slot-changes-page">
      <header className="page-header">
        <div>
          <h1>Slot-change requests</h1>
          <p>Ask your advisor to move one of your classes to another group before your schedule is processed.</p>
        </div>
      </header>

      {error && (
        <p role="alert" className="notice notice-danger" data-testid="slot-changes-error">
          {error}
        </p>
      )}

      {/* Req 40: the form, only while the schedule is Ready for Student Review */}
      <section className="panel stack" data-testid="slot-change-form">
        <h2>New request</h2>
        {!schedule && !noSchedule && !error && <Spinner />}
        {noSchedule && (
          <p className="muted" data-testid="slot-change-unavailable">
            Your schedule is not ready for review yet. You can request changes once your advisor completes it.
          </p>
        )}
        {schedule && !canRequest && (
          <p className="muted" data-testid="slot-change-closed">
            Your schedule is <StatusBadge status={schedule.status} />. Slot changes can only be requested while it is
            Ready for Student Review.
          </p>
        )}
        {schedule && canRequest && (
          <form className="stack" onSubmit={submitRequest}>
            <Field
              as="select"
              label="Class to change"
              value={slotId}
              onChange={(e) => setSlotId(e.target.value)}
              options={slotOptions(schedule.slots, pendingSlotIds)}
              hint={
                <>
                  See them all on <Link to="/schedule">My schedule</Link>.
                </>
              }
              testId="slot-change-slot"
            />
            <div className="field">
              <label htmlFor="slot-change-note" className="field-label">
                Preference note (optional)
              </label>
              <textarea
                id="slot-change-note"
                className="field-control"
                rows={3}
                maxLength={MAX_NOTE_LENGTH}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. a group on Sunday, or tutorial group 4"
                data-testid="slot-change-note"
              />
              <p className="field-hint">
                {note.length}/{MAX_NOTE_LENGTH} characters
              </p>
            </div>
            <div>
              <Button type="submit" loading={submitting} disabled={!slotId} testId="slot-change-submit">
                Send request
              </Button>
            </div>
          </form>
        )}
      </section>

      {/* Req 41: my requests with their answers; req 42: withdraw a pending one */}
      <section className="stack" data-testid="slot-change-list">
        <h2>My requests</h2>
        {!requests && !error && <Spinner />}
        {requests?.length === 0 && (
          <p className="panel empty-state" data-testid="slot-changes-empty">
            You have not requested any slot changes.
          </p>
        )}
        {requests?.map((request) => (
          <article className="panel stack" key={request.requestId} data-testid="slot-change">
            <header className="swap-request-head">
              <div>
                <h3>
                  <span className="tabular">{request.course?.code ?? 'Course'}</span> {request.course?.name}
                </h3>
                <p className="muted">
                  {slotText(request.currentSlot)} · requested {formatDateTime(request.createdAt)}
                  {request.withdrawnAt && <> · withdrawn {formatDateTime(request.withdrawnAt)}</>}
                </p>
              </div>
              <div className="swap-request-actions">
                <StatusBadge status={request.status} tone={TONES[request.status]} testId="slot-change-status" />
                {request.status === 'Pending' && (
                  <Button variant="secondary" size="sm" onClick={() => setWithdrawing(request)} testId="slot-change-withdraw">
                    Withdraw
                  </Button>
                )}
              </div>
            </header>

            {request.preferenceNote && (
              <p>
                <span className="muted">Your note: </span>
                {request.preferenceNote}
              </p>
            )}

            {request.response && (
              <div className="notice" data-testid="slot-change-response">
                <p>
                  <strong>
                    {request.status === 'Approved' ? 'Approved' : 'Answered'}
                    {request.response.respondedBy &&
                      ` by ${request.response.respondedBy.name} (${request.response.respondedBy.role})`}
                  </strong>
                  {request.response.respondedAt && <> · {formatDateTime(request.response.respondedAt)}</>}
                </p>
                {request.response.approvedSlot && <p>New slot: {slotText(request.response.approvedSlot)}</p>}
                {request.response.note && <p>“{request.response.note}”</p>}
              </div>
            )}
          </article>
        ))}
      </section>

      <ConfirmDialog
        open={Boolean(withdrawing)}
        title="Withdraw this request?"
        message="Your advisor will no longer see it. You can send a new one while your schedule is Ready for Student Review."
        confirmLabel="Withdraw"
        tone="danger"
        loading={busy}
        onConfirm={confirmWithdraw}
        onCancel={() => setWithdrawing(null)}
        testId="withdraw-slot-change"
      />
    </div>
  );
}
