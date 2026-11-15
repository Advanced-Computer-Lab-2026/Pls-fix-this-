// Req 36: other students' open swap requests I could complete: they want my current group and their
// group has exactly my courses. Shows the requester's group with its whole week and the groups they
// want, never who they are.
// Req 37: "Take this swap" moves me into their group (and them into mine), after one confirmation that
// also says what happens to my own open request, if I have one.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { Button, ConfirmDialog, Spinner, useToast } from '../../components/ui';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';

// Req 37: what completing a request does to my own open request (I may have one, req 35).
//   null: I have none; 'fulfilled': it asked for the group I move into; 'closes': it asked for others
export function ownRequestEffect(openRequest, requesterGroupId) {
  if (!openRequest) return null;
  const wanted = openRequest.desiredGroups.some((g) => String(g.tutorialGroupId) === String(requesterGroupId));
  return wanted ? 'fulfilled' : 'closes';
}

// openRequest: my own open request (from GET /swap-requests/me), or undefined;
// onCompleted(): reload the page's data after a swap (my group, my requests)
export function OpenSwapRequests({ openRequest, onCompleted }) {
  const toast = useToast();
  const [result, setResult] = useState(null); // { currentGroup, requests }
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [taking, setTaking] = useState(null); // the request being confirmed (req 37)
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null); // the swap just completed: { schedule, previousGroup, ownRequestClosed }
  const [cardError, setCardError] = useState(null); // { requestId, message } shown on a card
  const [deadline, setDeadline] = useState(''); // the swap deadline has passed (403)

  useEffect(() => {
    let cancelled = false;
    api
      .get('/swap-requests/open')
      .then((data) => !cancelled && setResult(data))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  // Req 37: complete the request; confirm: true when it closes my own open request (the dialog said so)
  async function take() {
    const request = taking;
    setBusy(true);
    setCardError(null);
    try {
      const swap = await api.post(`/swap-requests/${request.requestId}/complete`, openRequest ? { confirm: true } : {});
      toast.success(`Swap completed: you are now in ${swap.schedule.group}`);
      setDone(swap);
      setTaking(null);
      setReloadKey((k) => k + 1);
      onCompleted?.();
    } catch (err) {
      setTaking(null);
      if (err.status === 403 && /deadline/i.test(err.message)) {
        setDeadline(err.message);
      } else if (err.status === 404) {
        toast.error('This request is no longer available');
      } else {
        // e.g. 409: someone else completed it first, or it was withdrawn or expired meanwhile
        setCardError({ requestId: request.requestId, message: err.message });
        toast.error(err.message);
      }
      setReloadKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  }

  if (error) {
    return (
      <p role="alert" className="notice notice-danger" data-testid="open-swaps-error">
        {error}
      </p>
    );
  }
  if (!result) return <Spinner />;

  const effect = taking && ownRequestEffect(openRequest, taking.requesterGroup.tutorialGroupId);

  return (
    <div className="stack" data-testid="open-swaps">
      {done && (
        <section className="panel stack swap-done" data-testid="swap-done">
          <div className="swap-request-head">
            <div>
              <h2>
                Swap completed: you are now in <span className="tabular" data-testid="swap-done-group">{done.schedule.group}</span>
              </h2>
              <p className="muted">
                You moved from <span className="tabular">{done.previousGroup}</span>. Your courses stayed the same.
                {done.ownRequestClosed && ' Your own open request was closed.'}
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setDone(null)} testId="swap-done-close">
              Close
            </Button>
          </div>
          <WeeklySchedule slots={done.schedule.slots} testId="swap-done-week" />
        </section>
      )}

      {deadline && (
        <p role="alert" className="notice notice-danger" data-testid="open-swaps-deadline">
          {deadline}
        </p>
      )}

      {result.requests.length === 0 ? (
        <div className="panel empty-state" data-testid="open-swaps-empty">
          {/* one element, so the empty-state column layout keeps the sentence on one line */}
          <p>
            No open requests want {result.currentGroup ? <span className="tabular">{result.currentGroup}</span> : 'your group'} right now.
          </p>
        </div>
      ) : (
        <>
          <p className="muted">
            These students want your group <span className="tabular">{result.currentGroup}</span> and have exactly your courses.
            Taking one moves you into their group.
          </p>
          {result.requests.map((request) => (
            <article className="panel stack swap-request" key={request.requestId} data-testid="open-swap">
              <header className="swap-request-head">
                <div>
                  <h2>
                    Swap into <span className="tabular" data-testid="open-swap-group">{request.requesterGroup.group}</span>
                  </h2>
                  <p data-testid="open-swap-move">
                    You move: <span className="tabular">{result.currentGroup}</span> →{' '}
                    <span className="tabular">{request.requesterGroup.group}</span>
                  </p>
                  <p className="muted">
                    Wants{' '}
                    {request.desiredGroups.map((group, i) => (
                      <span key={group.tutorialGroupId}>
                        {i > 0 && ', '}
                        <span className={`tabular${group.isYourGroup ? ' swap-yours' : ''}`}>{group.group ?? '(removed)'}</span>
                        {group.isYourGroup && ' (yours)'}
                      </span>
                    ))}
                    {' · '}posted {formatDateTime(request.createdAt)}
                  </p>
                </div>
                <div className="swap-request-actions">
                  <Button onClick={() => setTaking(request)} disabled={Boolean(deadline)} testId="open-swap-take">
                    Take this swap
                  </Button>
                </div>
              </header>
              {cardError?.requestId === request.requestId && (
                <p role="alert" className="notice notice-danger" data-testid="open-swap-error">
                  {cardError.message}
                </p>
              )}
              {request.requesterGroup.slots && (
                <WeeklySchedule slots={request.requesterGroup.slots} testId="open-swap-week" />
              )}
            </article>
          ))}
        </>
      )}

      <ConfirmDialog
        open={Boolean(taking)}
        title={taking ? `Swap into ${taking.requesterGroup.group}?` : ''}
        message={
          taking && (
            <div className="stack">
              <span>
                Your lecture, tutorial and lab slots will all change to that group&apos;s. Your courses stay the same.
              </span>
              <span>This can&apos;t be undone (you can make a new swap request before the deadline).</span>
              {effect === 'fulfilled' && (
                <span data-testid="swap-own-note">Your own open request is fulfilled and will be closed.</span>
              )}
              {effect === 'closes' && (
                <span data-testid="swap-own-note">
                  This also closes your own open request (for{' '}
                  {openRequest.desiredGroups.map((g) => g.group).join(', ')}).
                </span>
              )}
            </div>
          )
        }
        confirmLabel="Swap"
        loading={busy}
        onConfirm={take}
        onCancel={() => setTaking(null)}
        testId="take-swap"
      />
    </div>
  );
}
