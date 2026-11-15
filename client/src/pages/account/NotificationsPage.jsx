// Reqs 4-5: every notification, newest first, as a list beside the opened one (like a mail client).
// Opening one marks it read; the bell count drops at once (shared NotificationsContext).
import { useState } from 'react';
import { formatDateTime, timeAgo } from '../../lib/format.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { useNotifications } from '../../session/NotificationsContext.jsx';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { EmptyState, FilterSelect, Notice, Panel, Skeleton, Toolbar } from '../../components/ui';
import { NotificationView } from '../home/StudentPanels.jsx';
import './account.css';

export function NotificationsPage() {
  const { notifications, unreadCount, status, error, markRead } = useNotifications();
  const [query, setQuery] = useQueryState();
  const [openId, setOpenId] = useState(null);

  const shown = [...notifications]
    .filter((n) => (query.show === 'unread' ? !n.read : true))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const opened = notifications.find((n) => n.id === openId);

  function open(n) {
    setOpenId(n.id);
    if (!n.read) markRead(n.id).catch(() => {});
  }

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle={status === 'ready' ? (unreadCount ? `${unreadCount} unread` : 'You’re all caught up.') : 'Updates about your requests and schedule.'}
      />
      {error && <Notice tone="danger">{error}</Notice>}
      <Panel padded={false}>
        <Toolbar>
          <FilterSelect
            label="Show"
            anyLabel="All notifications"
            value={query.show}
            onChange={(show) => setQuery({ show })}
            options={[{ value: 'unread', label: 'Unread only' }]}
          />
        </Toolbar>
        {status === 'loading' ? (
          <div className="panel-body stack-sm">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} width={`${80 - i * 10}%`} />
            ))}
          </div>
        ) : shown.length === 0 ? (
          <EmptyState icon="notifications" title={query.show === 'unread' ? 'No unread notifications' : 'No notifications yet'}>
            Updates about your requests and schedule show up here.
          </EmptyState>
        ) : (
          <div className={`inbox${opened ? ' is-reading' : ''}`}>
            <ul className="inbox-list" aria-label="Notifications">
              {shown.map((n) => (
                <li key={n.id}>
                  <button type="button" className={`inbox-item${n.read ? '' : ' is-unread'}`} aria-current={n.id === openId} onClick={() => open(n)}>
                    <span className="inbox-dot" aria-hidden="true" />
                    <span className="inbox-item-text">
                      <span className="inbox-item-title">
                        {n.title}
                        {!n.read && <span className="visually-hidden"> (unread)</span>}
                      </span>
                      <span className="inbox-item-message text-footnote text-secondary">{n.message}</span>
                      <time className="text-caption text-secondary" dateTime={n.createdAt} title={formatDateTime(n.createdAt)}>
                        {timeAgo(n.createdAt)}
                      </time>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="inbox-reader">
              {opened ? (
                <NotificationView note={opened} onBack={() => setOpenId(null)} />
              ) : (
                <EmptyState icon="notifications" title="Choose a notification">
                  It opens here.
                </EmptyState>
              )}
            </div>
          </div>
        )}
      </Panel>
    </>
  );
}
