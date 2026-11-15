// Req 36: other students' open swap requests I could complete: they want my current group and their
// group has exactly my courses. Shows the requester's group with its whole week and the groups they
// want, never who they are. Completing one (moving into their group) is req 37.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { Spinner } from '../../components/ui';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';

export function OpenSwapRequests() {
  const [result, setResult] = useState(null); // { currentGroup, requests }
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .get('/swap-requests/open')
      .then((data) => !cancelled && setResult(data))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) {
    return (
      <p role="alert" className="notice notice-danger" data-testid="open-swaps-error">
        {error}
      </p>
    );
  }
  if (!result) return <Spinner />;
  if (result.requests.length === 0) {
    return (
      <p className="panel empty-state" data-testid="open-swaps-empty">
        No open requests want {result.currentGroup ? <span className="tabular">{result.currentGroup}</span> : 'your group'} right now.
      </p>
    );
  }

  return (
    <div className="stack" data-testid="open-swaps">
      <p className="muted">
        These students want your group <span className="tabular">{result.currentGroup}</span> and have exactly your courses.
        Taking one moves you into their group.
      </p>
      {result.requests.map((request) => (
        <article className="panel stack swap-request" key={request.requestId} data-testid="open-swap">
          <header className="swap-request-head">
            <div>
              <h2>
                Group <span className="tabular" data-testid="open-swap-group">{request.requesterGroup.group}</span>
              </h2>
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
            {/* Req 37 (teammate): the "Take this swap" button goes here */}
          </header>
          {request.requesterGroup.slots && (
            <WeeklySchedule slots={request.requesterGroup.slots} testId="open-swap-week" />
          )}
        </article>
      ))}
    </div>
  );
}
