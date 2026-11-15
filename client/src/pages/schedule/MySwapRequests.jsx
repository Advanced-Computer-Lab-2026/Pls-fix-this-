// Reqs 38, 39: my whole-schedule swap requests (newest first) with their groups and statuses, and
// withdrawing the one that is still Open. Completed, withdrawn and expired ones stay as history.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { Button, ConfirmDialog, StatusBadge, useToast } from '../../components/ui';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';

// Swap request statuses (server: swaps.rules.js) -> badge colour
export const SWAP_TONES = { Open: 'warning', Completed: 'success', Withdrawn: 'neutral', Expired: 'neutral' };

// When each status was reached, shown under the badge
const WHEN = { Completed: 'completedAt', Withdrawn: 'withdrawnAt', Expired: 'expiredAt' };

// requests: from GET /swap-requests/me; onChanged reloads them after a withdrawal
export function MySwapRequests({ requests, onChanged }) {
  const toast = useToast();
  const [withdrawing, setWithdrawing] = useState(null); // the request being confirmed
  const [busy, setBusy] = useState(false);

  async function confirmWithdraw() {
    setBusy(true);
    try {
      await api.patch(`/swap-requests/${withdrawing.requestId}/withdraw`);
      toast.success('Swap request withdrawn');
      setWithdrawing(null);
      onChanged();
    } catch (err) {
      toast.error(err.message); // e.g. 409: it was completed or expired meanwhile
      setWithdrawing(null);
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  if (requests.length === 0) {
    return (
      <p className="panel empty-state" data-testid="my-swaps-empty">
        You have not made any swap requests yet.
      </p>
    );
  }

  return (
    <div className="stack" data-testid="my-swaps">
      {requests.map((request) => (
        <article className="panel stack swap-request" key={request.requestId} data-testid="my-swap">
          <header className="swap-request-head">
            <div>
              <h2>
                <span className="tabular">{request.currentGroup.group ?? 'Removed group'}</span>
                {' → '}
                <span className="tabular">
                  {request.desiredGroups.map((group) => group.group ?? 'removed group').join(', ')}
                </span>
              </h2>
              <p className="muted">
                Requested {formatDateTime(request.createdAt)}
                {WHEN[request.status] && request[WHEN[request.status]] && (
                  <> · {request.status.toLowerCase()} {formatDateTime(request[WHEN[request.status]])}</>
                )}
              </p>
              {/* Req 37: closed for me because I completed another student's swap */}
              {request.closedReason && (
                <p className="muted" data-testid="my-swap-closed-reason">
                  {request.closedReason}
                </p>
              )}
            </div>
            <div className="swap-request-actions">
              <StatusBadge status={request.status} tone={SWAP_TONES[request.status]} testId="my-swap-status" />
              {request.status === 'Open' && (
                <Button variant="secondary" size="sm" onClick={() => setWithdrawing(request)} testId="my-swap-withdraw">
                  Withdraw
                </Button>
              )}
            </div>
          </header>

          <details>
            <summary>Show the groups' weekly schedules</summary>
            <div className="swap-compare">
              {[request.currentGroup, ...request.desiredGroups].map((group, i) => (
                <section className="stack" key={`${group.tutorialGroupId}-${i}`}>
                  <h3>
                    {i === 0 ? 'My group ' : 'Wanted group '}
                    <span className="tabular">{group.group ?? '(removed)'}</span>
                  </h3>
                  {group.slots ? <WeeklySchedule slots={group.slots} testId="my-swap-week" /> : <p className="muted">This group no longer exists.</p>}
                </section>
              ))}
            </div>
          </details>
        </article>
      ))}

      <ConfirmDialog
        open={Boolean(withdrawing)}
        title="Withdraw swap request?"
        message="Other students will no longer see it. You can make a new request afterwards, before the swap deadline."
        confirmLabel="Withdraw"
        tone="danger"
        loading={busy}
        onConfirm={confirmWithdraw}
        onCancel={() => setWithdrawing(null)}
        testId="withdraw-swap"
      />
    </div>
  );
}
