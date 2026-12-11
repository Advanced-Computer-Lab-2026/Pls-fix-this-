// Reqs 34-39: a normal student's group swaps. "Groups" lists every group with exactly their courses,
// each with its week; pick one or more and request a swap (req 35). "My requests" shows them with
// their status and lets an open one be withdrawn (38-39). "Open requests" lists other students'
// requests that want this student's group, without saying who (36), and taking one moves the
// student into the requester's group (37). "Swap paths" (extra feature) shows every group the
// student can reach now and every way there: direct (one request) or double (two in one go).
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import { Badge, Button, Dialog, EmptyState, Notice, Panel, Skeleton, StatusBadge, Tabs, useToast } from '../../components/ui';
import './schedule.css';

// Req 37: what completing a request does to my own open request (I may have one, req 35).
//   null: I have none; 'fulfilled': it asked for the group I move into; 'closes': it asked for others
export function ownRequestEffect(openRequest, requesterGroupId) {
  if (!openRequest) return null;
  return openRequest.desiredGroups.some((g) => String(g.tutorialGroupId) === String(requesterGroupId)) ? 'fulfilled' : 'closes';
}

export function SwapGroupsPage() {
  const toast = useToast();
  const [query, setQuery] = useQueryState();
  const tab = query.tab ?? 'groups';
  const { data: options, error, reload: reloadOptions } = useLoad(() => api.get('/schedules/me/swap-groups'), []);
  const { data: mine, reload: reloadMine } = useLoad(() => api.get('/swap-requests/me').then((d) => d.requests).catch(() => []), []);
  const { data: open, reload: reloadOpen } = useLoad(() => api.get('/swap-requests/open').catch(() => ({ requests: [] })), []);
  // Double swap: every direct and two-step path to another group
  const { data: pathData, error: pathsError, reload: reloadPaths } = useLoad(() => api.get('/swap-requests/paths'), []);
  const [takingPath, setTakingPath] = useState(null); // the path being confirmed
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState('');
  const [actionError, setActionError] = useState('');
  const [taking, setTaking] = useState(null); // req 37: the request being confirmed
  const [done, setDone] = useState(null); // req 37: the swap just made { schedule, previousGroup, ownRequestClosed }

  const openRequest = (mine ?? []).find((r) => r.status === 'Open');
  const toggle = (id) => setPicked((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const effect = taking && ownRequestEffect(openRequest, taking.requesterGroup.tutorialGroupId);

  // Req 37: one confirmation (it already said what happens to my own request), so confirm: true is
  // sent whenever I have one
  async function take() {
    const request = taking;
    setBusy('take');
    setActionError('');
    try {
      const swap = await api.post(`/swap-requests/${request.requestId}/complete`, openRequest ? { confirm: true } : {});
      setTaking(null);
      setDone(swap);
      toast.success(`Swap completed: you’re now in ${swap.schedule.group}`);
    } catch (e) {
      setTaking(null);
      if (e.status === 404) toast.error('This request is no longer available');
      else setActionError(e.message); // 409 someone else took it first, 403 the swap deadline passed
    } finally {
      setBusy('');
      reloadOptions();
      reloadMine();
      reloadOpen();
      reloadPaths();
    }
  }

  // Double swap: take a path. A direct one is req 37's completion; a double one completes both
  // requests in one go (both or neither)
  async function takePath() {
    const path = takingPath;
    setBusy('path');
    setActionError('');
    try {
      const confirm = openRequest ? { confirm: true } : {};
      const swap =
        path.kind === 'direct'
          ? await api.post(`/swap-requests/${path.steps[0].requestId}/complete`, confirm)
          : await api.post('/swap-requests/double', { firstRequestId: path.steps[0].requestId, secondRequestId: path.steps[1].requestId, ...confirm });
      setTakingPath(null);
      setDone(swap);
      setPicked([]);
      toast.success(`Swap completed: you’re now in ${swap.schedule.group}`);
    } catch (e) {
      setTakingPath(null);
      if (e.status === 404) toast.error('This path is no longer available');
      else setActionError(e.message); // 409 someone took a step first, 403 the swap deadline passed
    } finally {
      setBusy('');
      reloadOptions();
      reloadMine();
      reloadOpen();
      reloadPaths();
    }
  }

  // The paths by the group they end in, in group order
  const destinations = [];
  for (const path of pathData?.paths ?? []) {
    const id = String(path.finalGroup.tutorialGroupId);
    let entry = destinations.find((d) => d.id === id);
    if (!entry) destinations.push((entry = { id, group: path.finalGroup, paths: [] }));
    entry.paths.push(path);
  }
  const pathEffect = takingPath && ownRequestEffect(openRequest, takingPath.finalGroup.tutorialGroupId);

  async function request() {
    setBusy('request');
    setActionError('');
    try {
      await api.post('/swap-requests', { desiredGroupIds: picked });
      toast.success('Swap request opened');
      setPicked([]);
      reloadMine();
      setQuery({ tab: 'mine' });
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy('');
    }
  }

  async function withdraw(r) {
    setBusy(r.requestId);
    setActionError('');
    try {
      await api.patch(`/swap-requests/${r.requestId}/withdraw`);
      toast.success('Swap request withdrawn');
      reloadMine();
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy('');
    }
  }

  if (error?.status === 403) {
    return (
      <>
        <PageHeader title="Swap groups" />
        <Panel>
          <EmptyState icon="swap" title="Swaps are for normal students">
            Advising students ask their advisor to change a slot from My schedule instead.
          </EmptyState>
        </Panel>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Swap groups"
        subtitle={options?.currentGroup ? `You’re in group ${options.currentGroup}.` : 'Swap your whole schedule with a group that has exactly your courses.'}
        actions={
          tab === 'groups' &&
          options?.groups.length > 0 && (
            <Button variant="primary" icon="swap" onClick={request} loading={busy === 'request'} disabled={!picked.length || Boolean(openRequest)}>
              {picked.length ? `Request a swap (${picked.length})` : 'Pick groups to swap to'}
            </Button>
          )
        }
      />
      <div className="stack">
        {(error && error.status !== 404) || actionError ? <Notice tone="danger">{actionError || error.message}</Notice> : null}
        {done && (
          <Panel
            title={`Swap completed: you’re now in ${done.schedule.group}`}
            description={`You moved from ${done.previousGroup}${done.via ? ` through ${done.via}` : ''}. Your courses stayed the same.${done.ownRequestClosed ? ' Your own open request was closed.' : ''}`}
            actions={
              <Button size="sm" variant="plain" onClick={() => setDone(null)}>
                Close
              </Button>
            }
          >
            <WeeklySchedule slots={done.schedule.slots} />
          </Panel>
        )}
        {openRequest && tab === 'groups' && (
          <Notice tone="info" title="You already have an open swap request">
            Withdraw it under My requests before asking for another.
          </Notice>
        )}

        <Panel padded={false}>
          <div className="schedule-tabs">
            <Tabs
              value={tab}
              onChange={(t) => setQuery({ tab: t === 'groups' ? '' : t })}
              tabs={[
                { id: 'groups', label: 'Groups', count: options?.groups.length },
                { id: 'mine', label: 'My requests', count: mine?.length || undefined },
                { id: 'open', label: 'Requests for my group', count: open?.requests.length || undefined },
                { id: 'paths', label: 'Swap paths', count: destinations.length || undefined },
              ]}
            />
          </div>
          <div className="panel-body">
            {tab === 'groups' &&
              (!options && !error ? (
                <Skeleton width="100%" height="14rem" radius="var(--radius-md)" />
              ) : !options || options.groups.length === 0 ? (
                <EmptyState icon="swap" title="No group to swap to">
                  {options?.currentGroup ? 'No other published group has exactly your courses.' : 'You need a processed schedule with a group first.'}
                </EmptyState>
              ) : (
                <div className="group-cards">
                  {options.groups.map((g) => {
                    const on = picked.includes(g.tutorialGroupId);
                    return (
                      <article key={g.tutorialGroupId} className={`group-card${on ? ' is-picked' : ''}`}>
                        <div className="group-card-head">
                          <h3 className="text-title3">Group {g.group}</h3>
                          <label className={`chip${on ? ' is-on' : ''}`}>
                            <input type="checkbox" checked={on} onChange={() => toggle(g.tutorialGroupId)} disabled={Boolean(openRequest)} />
                            {on ? 'Picked' : 'Pick'}
                          </label>
                        </div>
                        <WeeklySchedule slots={g.slots} />
                        <p className="text-footnote text-secondary">Days off: {g.daysOff?.join(', ') || 'none'}</p>
                      </article>
                    );
                  })}
                </div>
              ))}

            {tab === 'mine' &&
              (!mine ? (
                <Skeleton width="60%" />
              ) : mine.length === 0 ? (
                <EmptyState icon="swap" title="No swap requests yet">
                  Pick groups under Groups and request a swap.
                </EmptyState>
              ) : (
                <ul className="rows">
                  {mine.map((r) => (
                    <li key={r.requestId} className="inline-between">
                      <span className="stack-xs">
                        <span className="inline">
                          <strong>From {r.currentGroup.group ?? '—'}</strong>
                          <span className="text-secondary">to</span>
                          {r.desiredGroups.map((g) => (
                            <Badge key={g.tutorialGroupId}>{g.group ?? 'removed group'}</Badge>
                          ))}
                        </span>
                        <span className="text-footnote text-secondary">
                          Sent {formatDateTime(r.createdAt)}
                          {r.completedAt && <> · completed {formatDateTime(r.completedAt)}</>}
                          {r.withdrawnAt && <> · withdrawn {formatDateTime(r.withdrawnAt)}</>}
                          {r.expiredAt && <> · expired {formatDateTime(r.expiredAt)}</>}
                        </span>
                        {/* Req 37: closed for me because I completed another student's swap */}
                        {r.closedReason && <span className="text-footnote text-secondary">{r.closedReason}</span>}
                      </span>
                      <span className="inline">
                        <StatusBadge status={r.status} />
                        {r.status === 'Open' && (
                          <Button size="sm" variant="plain" loading={busy === r.requestId} onClick={() => withdraw(r)}>
                            Withdraw
                          </Button>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              ))}

            {tab === 'open' &&
              (!open ? (
                <Skeleton width="60%" />
              ) : open.requests.length === 0 ? (
                <EmptyState icon="swap" title="Nobody wants your group right now" />
              ) : (
                <div className="group-cards">
                  {open.requests.map((r) => (
                    <article key={r.requestId} className="group-card">
                      <div className="group-card-head">
                        <h3 className="text-title3">A student in {r.requesterGroup.group ?? '—'}</h3>
                        {/* Req 37 */}
                        <Button size="sm" variant="primary" icon="swap" onClick={() => setTaking(r)} loading={busy === 'take' && taking?.requestId === r.requestId}>
                          Take this swap
                        </Button>
                      </div>
                      <p className="text-callout">
                        You move: <strong className="tabular">{options?.currentGroup ?? 'your group'}</strong> →{' '}
                        <strong className="tabular">{r.requesterGroup.group ?? '—'}</strong>
                        <span className="text-footnote text-secondary"> · posted {formatDateTime(r.createdAt)}</span>
                      </p>
                      <div className="inline">
                        <span className="text-footnote text-secondary">Wants</span>
                        {r.desiredGroups.map((g) => (
                          <Badge key={g.tutorialGroupId} tone={g.isYourGroup ? 'accent' : 'neutral'}>
                            {g.group}
                            {g.isYourGroup ? ' (yours)' : ''}
                          </Badge>
                        ))}
                      </div>
                      <WeeklySchedule slots={r.requesterGroup.slots ?? []} />
                    </article>
                  ))}
                </div>
              ))}
            {/* Double swap: every group reachable now, with every way there */}
            {tab === 'paths' &&
              (pathsError ? (
                <Notice tone="danger">Couldn’t load your swap paths: {pathsError.message}</Notice>
              ) : !pathData ? (
                <Skeleton width="60%" />
              ) : !pathData.currentGroup ? (
                <EmptyState icon="swap" title="No group yet">
                  You need a processed schedule with a group before you can swap.
                </EmptyState>
              ) : destinations.length === 0 ? (
                <EmptyState icon="swap" title="No swap paths right now">
                  A path needs other students’ open requests: someone who wants your group (direct), and then someone who wants
                  theirs (double).
                </EmptyState>
              ) : (
                <div className="stack-sm">
                  <p className="text-callout text-secondary">
                    Direct: one swap with a student who wants your group. Double: two swaps in one go, through another group; both
                    happen or neither does, so you never stay in the middle group.
                  </p>
                  <div className="group-cards">
                    {destinations.map((d) => (
                      <article key={d.id} className="group-card">
                        <div className="group-card-head">
                          <h3 className="text-title3">Group {d.group.group ?? '—'}</h3>
                          <Badge>
                            {d.paths.length} way{d.paths.length === 1 ? '' : 's'}
                          </Badge>
                        </div>
                        <ul className="rows">
                          {d.paths.map((path) => (
                            <li key={path.steps.map((s) => s.requestId).join('-')} className="inline-between">
                              <span className="inline">
                                <Badge tone={path.kind === 'direct' ? 'success' : 'accent'}>{path.kind === 'direct' ? 'Direct' : 'Double'}</Badge>
                                <strong className="tabular">{path.groups.join(' → ')}</strong>
                              </span>
                              <Button size="sm" variant="primary" icon="swap" onClick={() => setTakingPath(path)}>
                                Take this path
                              </Button>
                            </li>
                          ))}
                        </ul>
                        <WeeklySchedule slots={d.group.slots ?? []} />
                        <p className="text-footnote text-secondary">Days off: {d.group.daysOff?.join(', ') || 'none'}</p>
                      </article>
                    ))}
                  </div>
                </div>
              ))}
          </div>
        </Panel>
      </div>

      {/* Double swap: one confirmation for the whole path, saying what happens to my own open request */}
      <Dialog
        open={Boolean(takingPath)}
        title={takingPath ? `Move to ${takingPath.finalGroup.group}?` : ''}
        description={
          takingPath?.kind === 'double'
            ? `Two swaps in one go: ${takingPath.groups.join(' → ')}. Both happen or neither does. Your courses stay the same.`
            : 'Your lecture, tutorial and lab slots will all change to that group’s. Your courses stay the same.'
        }
        onClose={() => setTakingPath(null)}
        submitLabel={takingPath?.kind === 'double' ? 'Swap twice' : 'Swap'}
        onSubmit={takePath}
        submitting={busy === 'path'}
      >
        <p className="text-callout">This can’t be undone (you can make a new swap request before the deadline).</p>
        {pathEffect === 'fulfilled' && <Notice tone="info">Your own open request is fulfilled and will be closed.</Notice>}
        {pathEffect === 'closes' && (
          <Notice tone="warning">
            This also closes your own open request (for {openRequest.desiredGroups.map((g) => g.group).join(', ')}).
          </Notice>
        )}
      </Dialog>

      {/* Req 37: one confirmation, which already says what happens to my own open request */}
      <Dialog
        open={Boolean(taking)}
        title={taking ? `Swap into ${taking.requesterGroup.group}?` : ''}
        description="Your lecture, tutorial and lab slots will all change to that group’s. Your courses stay the same."
        onClose={() => setTaking(null)}
        submitLabel="Swap"
        onSubmit={take}
        submitting={busy === 'take'}
      >
        <p className="text-callout">This can’t be undone (you can make a new swap request before the deadline).</p>
        {effect === 'fulfilled' && <Notice tone="info">Your own open request is fulfilled and will be closed.</Notice>}
        {effect === 'closes' && (
          <Notice tone="warning">
            This also closes your own open request (for {openRequest.desiredGroups.map((g) => g.group).join(', ')}).
          </Notice>
        )}
      </Dialog>
    </>
  );
}
