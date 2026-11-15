// Req 5: the user's notifications, newest first. Clicking an unread one marks it read.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Spinner, useToast } from '../../components/ui';
import { formatDateTime, timeAgo } from '../../lib/format.js';
// The shared provider (session/) also drives the bell in the header
import { useNotifications } from '../../session/NotificationsContext.jsx';
import './notifications.css';

export function NotificationsPage() {
  const { notifications, unreadCount, status, error, reload, markRead } = useNotifications();
  const toast = useToast();
  const [markingAll, setMarkingAll] = useState(false);

  // Opening the page fetches again, so nothing that arrived since login is missed
  useEffect(() => {
    reload();
  }, [reload]);

  async function handleOpen(notification) {
    if (notification.read) return;
    try {
      await markRead(notification.id);
    } catch (err) {
      toast.error(err.message);
    }
  }

  // No bulk endpoint: each unread one is marked on its own, all at once
  async function handleMarkAll() {
    setMarkingAll(true);
    const results = await Promise.allSettled(notifications.filter((n) => !n.read).map((n) => markRead(n.id)));
    setMarkingAll(false);
    const failed = results.filter((result) => result.status === 'rejected').length;
    if (failed) toast.error(`${failed} could not be marked as read. Try again.`);
  }

  return (
    <div className="page lina-page" data-testid="notifications-page">
      <header className="page-header">
        <div>
          <h1>Notifications</h1>
          <p data-testid="notifications-summary">
            {unreadCount > 0 ? `${unreadCount} unread` : 'You are all caught up.'}
          </p>
        </div>
        {unreadCount > 0 && (
          <Button variant="secondary" onClick={handleMarkAll} loading={markingAll} data-testid="notifications-mark-all">
            Mark all as read
          </Button>
        )}
      </header>

      {status === 'loading' && <Spinner label="Loading notifications" />}

      {status === 'error' && (
        <p role="alert" className="notice notice-danger" data-testid="notifications-error">
          {error}
        </p>
      )}

      {status === 'ready' && notifications.length === 0 && (
        <div className="panel empty-state" data-testid="notifications-empty">
          <h2>No notifications yet</h2>
          <p className="muted">Updates about your account, schedule and advising will appear here.</p>
        </div>
      )}

      {notifications.length > 0 && (
        <ul className="notifications" data-testid="notifications-list">
          {notifications.map((n) => (
            <li key={n.id}>
              <div
                className={`notification ${n.read ? '' : 'is-unread'}`}
                aria-label={`${n.read ? '' : 'Unread: '}${n.title}`}
                data-testid="notifications-item"
                data-id={n.id}
                data-read={n.read}
              >
                <span className="notification-dot" aria-hidden="true" />
                {/* The whole row opens the notification on its own page; the button below stays above it */}
                <Link to={`/notifications/${n.id}`} className="notification-body notification-link" data-testid="notifications-open">
                  <span className="notification-title">{n.title}</span>
                  <span className="notification-message">{n.message}</span>
                </Link>
                <div className="notification-actions">
                  <time className="notification-time" dateTime={n.createdAt} title={formatDateTime(n.createdAt)}>
                    {timeAgo(n.createdAt)}
                  </time>
                  {!n.read && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleOpen(n)}
                      aria-label={`Mark "${n.title}" as read`}
                      data-testid="notifications-mark-read"
                    >
                      Mark as read
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
