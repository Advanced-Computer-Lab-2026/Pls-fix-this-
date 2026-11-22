// Reqs 34-39: a normal student's group swaps. "Groups" lists every group with exactly their courses,
// each with its week; pick one or more and request a swap (req 35). "My requests" shows them with
// their status and lets an open one be withdrawn (38-39). "Open requests" lists other students'
// requests that want this student's group, without saying who (36).
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import { Badge, Button, EmptyState, Notice, Panel, Skeleton, StatusBadge, Tabs, useToast } from '../../components/ui';
import './schedule.css';

export function SwapGroupsPage() {
  const toast = useToast();
  const [query, setQuery] = useQueryState();
  const tab = query.tab ?? 'groups';
  const { data: options, error } = useLoad(() => api.get('/schedules/me/swap-groups'), []);
  const { data: mine, reload: reloadMine } = useLoad(() => api.get('/swap-requests/me').then((d) => d.requests).catch(() => []), []);
  const { data: open } = useLoad(() => api.get('/swap-requests/open').catch(() => ({ requests: [] })), []);
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState('');
  const [actionError, setActionError] = useState('');

  const openRequest = (mine ?? []).find((r) => r.status === 'Open');
  const toggle = (id) => setPicked((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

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
                        <span className="text-footnote text-secondary">{formatDateTime(r.createdAt)}</span>
                      </div>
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
          </div>
        </Panel>
      </div>
    </>
  );
}
