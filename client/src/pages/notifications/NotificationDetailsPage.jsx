// One notification on a page of its own, opened from a row of the notifications list (reqs 4-5).
// Opening it marks it read, so the bell count drops at once (shared NotificationsContext). It is
// shown the way the earlier inbox showed an opened notification (NotificationView), with Back
// returning to the list.
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useGoBack } from '../../hooks/useGoBack.js';
import { Icon, Spinner } from '../../components/ui';
import { useNotifications } from '../../session/NotificationsContext.jsx';
import { NotificationView } from '../home/StudentPanels.jsx';
import './notifications.css';

export function NotificationDetailsPage() {
  const { id } = useParams();
  const goBack = useGoBack(); // one step back: the notifications list as it was left
  const { notifications, status, error, markRead } = useNotifications();
  const note = notifications.find((n) => String(n.id) === id);
  // Marked read once per opened notification: if the server refuses, the shared list puts it back
  // to unread, and trying again on every change would loop without end
  const markedFor = useRef(null);
  const [markError, setMarkError] = useState('');

  useEffect(() => {
    document.title = `${note?.title ?? 'Notification'} · Advisely`;
  }, [note?.title]);

  useEffect(() => {
    if (!note || note.read || markedFor.current === note.id) return;
    markedFor.current = note.id;
    setMarkError('');
    markRead(note.id).catch((err) => setMarkError(`It could not be marked as read: ${err.message}`));
  }, [note, markRead]);

  const backLink = (
    <Link to="/notifications" className="notification-back" data-testid="notification-back">
      <Icon name="chevron-left" size={16} />
      All notifications
    </Link>
  );

  if (status === 'loading') return <Spinner fullPage label="Loading the notification" />;

  if (!note) {
    return (
      <div className="page lina-page" data-testid="notification-page">
        {backLink}
        <div className="panel empty-state" data-testid="notification-missing">
          <h2>Notification not found</h2>
          <p className="muted">{error || 'It may have been removed. Go back to see your notifications.'}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page lina-page" data-testid="notification-page">
      {markError && (
        <p role="alert" className="notice notice-danger" data-testid="notification-mark-error">
          {markError}
        </p>
      )}
      <section className="panel notification-page">
        <NotificationView note={note} onBack={() => goBack('/notifications')} />
      </section>
    </div>
  );
}
