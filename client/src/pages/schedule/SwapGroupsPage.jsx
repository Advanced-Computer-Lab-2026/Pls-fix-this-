// Req 34: the other groups a normal student could swap into: groups of the same term with exactly
// the student's courses. Choosing one shows its whole week next to the student's own.
// Read-only in Sprint 1: there is nothing to submit yet.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { Spinner } from '../../components/ui';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import './schedule.css';

export function SwapGroupsPage() {
  const [result, setResult] = useState(null); // { termId, currentGroup, groups }
  const [mine, setMine] = useState(null);
  const [chosenId, setChosenId] = useState('');
  const [unavailable, setUnavailable] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .get('/schedules/me/swap-groups')
      .then(async (data) => {
        const { schedule } = await api.get('/schedules/me', { termId: data.termId });
        if (cancelled) return;
        setResult(data);
        setMine(schedule);
        setChosenId(data.groups[0]?.tutorialGroupId ?? '');
      })
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 404) setUnavailable(true); // no schedule yet
        else setError(err.message); // 403: only normal students swap groups
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const chosen = result?.groups.find((group) => group.tutorialGroupId === chosenId) ?? null;

  return (
    <div className="page" data-testid="swap-page">
      <header className="page-header">
        <div>
          <h1>Swap groups</h1>
          <p>Groups with exactly your courses. Compare a group's week with yours; swap requests open in a later release.</p>
        </div>
      </header>

      {error && (
        <p role="alert" className="notice notice-danger" data-testid="swap-error">
          {error}
        </p>
      )}
      {unavailable && (
        <p className="panel empty-state" data-testid="swap-unavailable">
          Your schedule is not available yet, so there are no groups to compare.
        </p>
      )}
      {!result && !error && !unavailable && <Spinner />}

      {result && result.groups.length === 0 && (
        <p className="panel empty-state" data-testid="swap-empty">
          No other group has exactly your courses{result.currentGroup ? ` (you are in ${result.currentGroup})` : ''}.
        </p>
      )}

      {result && result.groups.length > 0 && (
        <>
          <div className="swap-groups" role="group" aria-label="Eligible groups" data-testid="swap-groups">
            {result.groups.map((group) => (
              <button
                key={group.tutorialGroupId}
                type="button"
                className="swap-group tabular"
                aria-pressed={group.tutorialGroupId === chosenId}
                onClick={() => setChosenId(group.tutorialGroupId)}
                data-testid="swap-group"
              >
                {group.group}
              </button>
            ))}
          </div>

          <div className="swap-compare">
            <section className="panel stack" data-testid="swap-mine">
              <h2>
                My group <span className="tabular">{result.currentGroup}</span>
              </h2>
              <WeeklySchedule slots={mine.slots} testId="swap-mine-week" />
            </section>
            {chosen && (
              <section className="panel stack" data-testid="swap-other">
                <h2>
                  Group <span className="tabular" data-testid="swap-other-label">{chosen.group}</span>
                </h2>
                <WeeklySchedule slots={chosen.slots} testId="swap-other-week" />
              </section>
            )}
          </div>
        </>
      )}
    </div>
  );
}
