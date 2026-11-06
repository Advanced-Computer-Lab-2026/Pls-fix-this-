// Pieces every Home layout uses: the current term, a titled card, a loading skeleton and the
// latest notifications.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { timeAgo } from '../../lib/format.js';
import { useNotifications } from '../notifications/NotificationsContext.jsx';
import { Icon } from '../../components/ui';

// The ongoing term, else the next one to start; null when the list fails or is empty
export function useCurrentTerm() {
  const [term, setTerm] = useState(undefined);
  useEffect(() => {
    let cancelled = false;
    api
      .get('/academic-terms')
      .then(({ terms }) => {
        if (cancelled) return;
        const upcoming = terms.filter((t) => t.phase === 'upcoming').sort((a, b) => new Date(a.startDate) - new Date(b.startDate));
        setTerm(terms.find((t) => t.phase === 'ongoing') ?? upcoming[0] ?? null);
      })
      .catch(() => !cancelled && setTerm(null));
    return () => {
      cancelled = true;
    };
  }, []);
  return term;
}

// A titled box with an optional "View all" link in its corner
export function Card({ title, to, linkLabel = 'View all', children, className = '', testId }) {
  return (
    <section className={`panel home-card ${className}`} data-testid={testId}>
      <div className="home-card-head">
        <h2>{title}</h2>
        {to && (
          <Link to={to} className="home-card-link">
            {linkLabel}
            <Icon name="chevronRight" size={14} />
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

export function CardSkeleton({ lines = 3 }) {
  return (
    <div className="home-skeleton" aria-hidden="true">
      {Array.from({ length: lines }, (_, index) => (
        <span key={index} className="datatable-skeleton" style={{ '--skeleton-width': `${90 - index * 18}%` }} />
      ))}
    </div>
  );
}

export function RecentNotices() {
  const { notifications, status } = useNotifications();
  if (status === 'loading' && notifications.length === 0) return <CardSkeleton />;
  const recent = notifications.slice(0, 4);
  if (recent.length === 0) return <p className="muted">You're all caught up.</p>;
  return (
    <ul className="home-notices">
      {recent.map((notice) => (
        <li key={notice.id} className={notice.read ? undefined : 'is-unread'}>
          <span className="home-notice-title">{notice.title}</span>
          <span className="home-notice-time muted">{timeAgo(notice.createdAt)}</span>
        </li>
      ))}
    </ul>
  );
}
