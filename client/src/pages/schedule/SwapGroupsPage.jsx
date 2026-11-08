// Req 34: the other groups a normal student could swap into: groups of the same term with exactly
// the student's courses. Choosing one shows its whole week next to the student's own.
// Read-only in Sprint 1: there is nothing to submit yet.
// Left: the student's group (charcoal) and the groups they could move to (the chosen one mint),
// with what moving would change. Right: the two weeks side by side.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { Spinner } from '../../components/ui';
import { DAYS, WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import { compareWeeks } from './scheduleFormat.js';
import './schedule.css';

const daysText = (keys = []) => (keys.length ? keys.map((key) => DAYS.find((day) => day.key === key)?.label ?? key).join(', ') : 'None');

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
  const change = chosen && mine ? compareWeeks(mine.slots, chosen.slots) : null;

  return (
    <div className="page" data-testid="swap-page">
      <header className="page-header">
        <div>
          <p className="page-eyebrow">Compare groups</p>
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
        <div className="swap-layout">
          <aside className="swap-side">
            <div className="swap-mine-card" data-testid="swap-mine">
              <span className="swap-card-kicker">Your group</span>
              <strong className="swap-card-group tabular">{result.currentGroup}</strong>
              <span className="swap-card-meta">Days off: {daysText(mine?.daysOff)}</span>
            </div>

            <p className="swap-side-label">
              {result.groups.length} {result.groups.length === 1 ? 'group' : 'groups'} you could move to
            </p>
            <div className="swap-groups" role="group" aria-label="Eligible groups" data-testid="swap-groups">
              {result.groups.map((group) => (
                <button
                  key={group.tutorialGroupId}
                  type="button"
                  className="swap-group"
                  aria-pressed={group.tutorialGroupId === chosenId}
                  onClick={() => setChosenId(group.tutorialGroupId)}
                  data-testid="swap-group"
                >
                  <span className="swap-group-head">
                    <strong className="tabular">{group.group}</strong>
                    {group.tutorialGroupId === chosenId && <span className="swap-group-flag">Comparing</span>}
                  </span>
                  <span className="swap-group-meta">Days off: {daysText(group.daysOff)}</span>
                </button>
              ))}
            </div>

            {change && (
              <div className="swap-change" data-testid="swap-change">
                <p className="swap-change-title">What would change</p>
                <dl>
                <div>
                  <dt>Classes that move</dt>
                  <dd className="tabular">
                    {change.moved} of {change.total}
                  </dd>
                </div>
                <div>
                  <dt>Days on campus</dt>
                  <dd className="tabular">
                    {change.daysNow} → {change.daysThen}
                  </dd>
                </div>
                </dl>
              </div>
            )}
          </aside>

          <div className="swap-compare">
            <section className="panel stack" aria-labelledby="swap-mine-title">
              <h2 id="swap-mine-title">
                Your week · <span className="tabular">{result.currentGroup}</span>
              </h2>
              <WeeklySchedule slots={mine.slots} variant="portal" testId="swap-mine-week" />
            </section>
            {chosen && (
              <section className="panel stack swap-other" aria-labelledby="swap-other-title" data-testid="swap-other">
                <h2 id="swap-other-title">
                  <span className="tabular" data-testid="swap-other-label">
                    {chosen.group}
                  </span>{' '}
                  week
                </h2>
                <WeeklySchedule slots={chosen.slots} variant="portal" testId="swap-other-week" />
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
