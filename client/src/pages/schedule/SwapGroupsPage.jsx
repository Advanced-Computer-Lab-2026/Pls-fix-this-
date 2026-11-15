// Whole-schedule swaps for normal students, in three tabs:
// - Groups (reqs 34, 35): the groups of my term with exactly my courses, each week next to mine,
//   and a request to swap into one or more of them (before the swap deadline, one open request)
// - My requests (reqs 38, 39): my requests with their statuses; withdraw the open one
// - Open requests (req 36): other students' requests I could complete
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { Button, Spinner, useToast } from '../../components/ui';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import { MySwapRequests } from './MySwapRequests.jsx';
import { OpenSwapRequests } from './OpenSwapRequests.jsx';
import '../students/students.css'; // the tab bar
import './schedule.css';

const TABS = [
  { id: 'groups', label: 'Groups' },
  { id: 'mine', label: 'My requests' },
  { id: 'open', label: 'Open requests' },
];

export function SwapGroupsPage() {
  const toast = useToast();
  const [result, setResult] = useState(null); // { termId, currentGroup, groups }
  const [mine, setMine] = useState(null);
  const [myRequests, setMyRequests] = useState([]);
  const [chosenId, setChosenId] = useState('');
  const [wanted, setWanted] = useState([]); // tutorial group ids to ask for (req 35)
  const [submitting, setSubmitting] = useState(false);
  const [tab, setTab] = useState('groups');
  const [unavailable, setUnavailable] = useState(false);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0); // bumped after a swap (req 37): my group changed

  const loadMyRequests = useCallback(
    () => api.get('/swap-requests/me').then((data) => setMyRequests(data.requests)).catch((err) => toast.error(err.message)),
    [toast]
  );

  useEffect(() => {
    let cancelled = false;
    api
      .get('/schedules/me/swap-groups')
      .then(async (data) => {
        const [{ schedule }, { requests }] = await Promise.all([
          api.get('/schedules/me', { termId: data.termId }),
          api.get('/swap-requests/me'),
        ]);
        if (cancelled) return;
        setResult(data);
        setMine(schedule);
        setMyRequests(requests);
        setChosenId((current) =>
          data.groups.some((group) => group.tutorialGroupId === current) ? current : data.groups[0]?.tutorialGroupId ?? ''
        );
      })
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 404) setUnavailable(true); // no schedule yet
        else setError(err.message); // 403: only normal students swap groups
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const chosen = result?.groups.find((group) => group.tutorialGroupId === chosenId) ?? null;
  const openRequest = myRequests.find((request) => request.status === 'Open');

  function toggleWanted(id) {
    setWanted((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  // req 35
  async function submitRequest() {
    setSubmitting(true);
    try {
      await api.post('/swap-requests', { desiredGroupIds: wanted });
      toast.success('Swap request sent');
      setWanted([]);
      await loadMyRequests();
      setTab('mine');
    } catch (err) {
      toast.error(err.message); // e.g. 403 after the swap deadline, 409 one open request at a time
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="page" data-testid="swap-page">
      <header className="page-header">
        <div>
          <h1>Swap groups</h1>
          <p>Swap your whole schedule with a student in a group that has exactly your courses.</p>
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

      {result && (
        <>
          <div className="student-tabs" role="tablist" aria-label="Swap sections">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                id={`swap-tab-${t.id}`}
                aria-selected={tab === t.id}
                aria-controls={`swap-panel-${t.id}`}
                className="student-tab"
                onClick={() => setTab(t.id)}
                data-testid={`swap-tab-${t.id}`}
              >
                {t.label}
                {t.id === 'mine' && myRequests.length > 0 && <span className="muted tabular"> ({myRequests.length})</span>}
              </button>
            ))}
          </div>

          <section role="tabpanel" id={`swap-panel-${tab}`} aria-labelledby={`swap-tab-${tab}`} className="stack">
            {tab === 'groups' && result.groups.length === 0 && (
              <p className="panel empty-state" data-testid="swap-empty">
                No other group has exactly your courses{result.currentGroup ? ` (you are in ${result.currentGroup})` : ''}.
              </p>
            )}

            {tab === 'groups' && result.groups.length > 0 && (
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

                {/* Req 35: ask to swap into one or more of these groups */}
                <section className="panel stack" data-testid="swap-request-form">
                  <h2>Request a swap</h2>
                  {openRequest ? (
                    <p className="notice" data-testid="swap-request-open">
                      You already have an open request ({openRequest.currentGroup.group} →{' '}
                      {openRequest.desiredGroups.map((g) => g.group).join(', ')}). Withdraw it in{' '}
                      <button type="button" className="link-button" onClick={() => setTab('mine')}>
                        My requests
                      </button>{' '}
                      to make a new one.
                    </p>
                  ) : (
                    <>
                      <p className="muted">
                        Pick the groups you would accept. Your current group ({result.currentGroup}) and your whole schedule
                        are taken from your processed schedule.
                      </p>
                      <div className="swap-groups" role="group" aria-label="Groups to ask for">
                        {result.groups.map((group) => (
                          <label key={group.tutorialGroupId} className="swap-group swap-choice tabular">
                            <input
                              type="checkbox"
                              checked={wanted.includes(group.tutorialGroupId)}
                              onChange={() => toggleWanted(group.tutorialGroupId)}
                              data-testid="swap-want"
                            />{' '}
                            {group.group}
                          </label>
                        ))}
                      </div>
                      <div>
                        <Button onClick={submitRequest} loading={submitting} disabled={wanted.length === 0} testId="swap-submit">
                          Request swap
                        </Button>
                      </div>
                    </>
                  )}
                </section>
              </>
            )}

            {tab === 'mine' && <MySwapRequests requests={myRequests} onChanged={loadMyRequests} />}
            {tab === 'open' && (
              <OpenSwapRequests openRequest={openRequest} onCompleted={() => setReloadKey((k) => k + 1)} />
            )}
          </section>
        </>
      )}
    </div>
  );
}
