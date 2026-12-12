// The boxes only students see on their home page: today's classes, their own details, and their
// latest notifications. Each loads on its own.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDate, formatDateTime, formatMoney, timeAgo } from '../../lib/format.js';
import { useSession } from '../../session/SessionContext.jsx';
import { useNotifications } from '../../session/NotificationsContext.jsx';
import { Badge, Icon, Panel, Skeleton } from '../../components/ui';
import { PersonAvatar } from '../../components/ui/PersonCell.jsx';
import { nextClassDay, todaysClasses } from './homeRules.js';
import logo from '../../assets/guc-logo.png';
import { MessageButton } from '../messages/MessageButton.jsx';
import './home.css';

function PanelLink({ to, children }) {
  return (
    <Link to={to} className="home-panel-link">
      {children}
      <Icon name="chevron-right" size={16} />
    </Link>
  );
}

// ---------- Today's classes ----------
// Loads the student's week, then shows today's part of it (TodaySchedule)
export function TodayPanel() {
  const [state, setState] = useState({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    api
      .get('/schedules/me')
      .then(({ schedule }) => !cancelled && setState({ status: 'ready', slots: schedule?.slots ?? [] }))
      // 404: no schedule yet for this term; anything else: it couldn't be loaded
      .catch((err) => !cancelled && setState({ status: err?.status === 404 ? 'missing' : 'failed' }));
    return () => {
      cancelled = true;
    };
  }, []);

  return <TodaySchedule status={state.status} slots={state.slots} />;
}

// What the box looks like for a week of slots (also shown with example data on /dev/ui)
//   status: loading | failed | missing | ready
export function TodaySchedule({ status, slots = [], now = new Date() }) {
  let body;
  if (status === 'loading') {
    body = (
      <div className="today-list">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} width="100%" height="3.5rem" radius="var(--radius-md)" />
        ))}
      </div>
    );
  } else if (status === 'failed') {
    body = <p className="text-callout text-secondary">Couldn’t load your schedule. Try reloading the page.</p>;
  } else if (status === 'missing') {
    body = <p className="text-callout text-secondary">Your schedule for this term isn’t ready yet.</p>;
  } else {
    const { day, classes } = todaysClasses(slots, now);
    if (classes.length) {
      body = <ClassList classes={classes} />;
    } else {
      // Nothing today: say so, then show the next day that has classes
      const next = nextClassDay(slots, now);
      body = (
        <div className="today-free">
          <p className="today-free-title">
            <Icon name="check" size={18} />
            {day === 'Fri' ? 'It’s Friday: no classes today.' : 'No classes today.'}
          </p>
          {next ? (
            <>
              <p className="today-next-heading text-footnote text-secondary">
                Next classes: <strong>{next.dayName}</strong>, {next.label}
              </p>
              <ClassList classes={next.classes} />
            </>
          ) : (
            <p className="text-callout text-secondary">You have no classes scheduled this week.</p>
          )}
        </div>
      );
    }
  }

  return (
    <Panel title="Today’s schedule" className="home-today" actions={<PanelLink to="/schedule">Full week</PanelLink>}>
      {body}
    </Panel>
  );
}

function ClassList({ classes }) {
  return (
    <ol className="today-list">
      {classes.map((slot) => (
        <li
          key={slot.slotId}
          className={`today-class${slot.isNow ? ' is-now' : ''}${slot.isDone ? ' is-done' : ''}`}
        >
          <span className="today-time tabular">
            <span>{slot.startTime}</span>
            <span className="text-secondary">{slot.endTime}</span>
          </span>
          <span className="today-info">
            <span className="today-course">
              <strong>{slot.courseCode}</strong> {slot.courseName}
            </span>
            <span className="text-footnote text-secondary">
              {slot.type} {slot.groupNumber} · {slot.room}
              {slot.instructor ? ` · ${slot.instructor}` : ''}
            </span>
          </span>
          {slot.isNow && <Badge tone="success">Now</Badge>}
          {slot.isNext && <Badge tone="accent">Next</Badge>}
          {slot.isDone && <span className="visually-hidden">(finished)</span>}
        </li>
      ))}
    </ol>
  );
}

// ---------- The student's own details (standing and GPA are on the profile page) ----------
export function DetailsPanel() {
  const { profile, isAdvisingStudent } = useSession();
  const [wallet, setWallet] = useState({ loading: isAdvisingStudent });

  useEffect(() => {
    if (!isAdvisingStudent) return undefined;
    let cancelled = false;
    api
      .get('/wallets/me')
      .then((data) => !cancelled && setWallet({ loading: false, text: formatMoney(data.balance, data.currency) }))
      .catch(() => !cancelled && setWallet({ loading: false, text: null }));
    return () => {
      cancelled = true;
    };
  }, [isAdvisingStudent]);

  const rows = [
    { label: 'Student ID', value: profile?.studentId },
    { label: 'Major', value: profile?.major },
    { label: 'Semester', value: profile?.currentSemester },
  ];
  if (isAdvisingStudent) {
    rows.push(
      { label: 'Advisor', value: profile?.assignedAdvisor?.fullName ?? 'Not assigned yet' },
      { label: 'Wallet', value: wallet.loading ? <Skeleton width="4rem" /> : wallet.text ?? '—' }
    );
  }

  return (
    <Panel title="Your details" className="home-details" actions={<PanelLink to="/profile">View profile</PanelLink>}>
      <dl className="details-list">
        {rows.map((row) => (
          <div key={row.label} className="details-row">
            <dt>{row.label}</dt>
            <dd className="tabular">{row.value ?? '—'}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

// When the student's own advisor is expected back: "today", "tomorrow", "in 8 days"
function backIn(until) {
  const days = Math.round((new Date(until).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / (24 * 60 * 60 * 1000));
  if (days <= 0) return 'today';
  return days === 1 ? 'tomorrow' : `in ${days} days`;
}

// ---------- Advisor chat: the advising student's advisor, with Message ----------
// While their advisor is on sick leave (Sprint 3), it says who looks after them, for whom and until when
export function AdvisorPanel() {
  const { profile, isAdvisingStudent } = useSession();
  const advisor = profile?.assignedAdvisor;
  const cover = profile?.advisorCover;
  if (!isAdvisingStudent || !advisor) return null;
  const firstName = advisor.fullName.split(' ')[0];
  return (
    <section className="panel home-advisor" aria-label="Your advisor">
      <PersonAvatar name={advisor.fullName} />
      <span className="home-advisor-text">
        <span className="text-footnote text-secondary">{cover ? `Your advisor${cover.until ? ` until ${formatDate(cover.until)}` : ' for now'}` : 'Your advisor'}</span>
        <strong>{advisor.fullName}</strong>
        <a href={`mailto:${advisor.gucEmail}`} className="text-footnote">
          {advisor.gucEmail}
        </a>
      </span>
      {cover && (
        <span className="home-advisor-cover text-callout">
          {firstName} is looking after you while <strong>{cover.coverFor?.fullName ?? 'your advisor'}</strong> is away. Your schedule and requests are all still here.
          {cover.until && <span className="text-secondary"> Expected back {backIn(cover.until)}.</span>}
        </span>
      )}
      {!cover && <MessageButton size="md">Message</MessageButton>}
    </section>
  );
}

// ---------- Latest notifications ----------
// Click one to open it: it takes over the box (the title stays), with a Back button.
// Notifications come from the system (e.g. an advisor being assigned); they store no sender, so
// the sender shown is Advisely itself, not a person.
export function NotificationsPanel({ limit = 4 }) {
  const { notifications = [], status, markRead } = useNotifications() ?? {};
  const [openId, setOpenId] = useState(null);
  // The API names the id "id"
  const latest = [...notifications].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, limit);
  const opened = notifications.find((n) => n.id === openId);

  function open(note) {
    setOpenId(note.id);
    // Opening an unread one marks it as read (if that fails, the unread dot simply comes back)
    if (!note.read) markRead?.(note.id)?.catch(() => {});
  }

  let body;
  if (opened) {
    body = <NotificationView note={opened} onBack={() => setOpenId(null)} />;
  } else if (status === 'loading') {
    body = (
      <div className="notes-list">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} width="85%" />
        ))}
      </div>
    );
  } else if (latest.length === 0) {
    body = <p className="text-callout text-secondary">No notifications yet.</p>;
  } else {
    body = (
      <ul className="notes-list">
        {latest.map((n) => (
          <li key={n.id}>
            <button type="button" className={`note${n.read ? '' : ' is-unread'}`} onClick={() => open(n)}>
              <span className="note-dot" aria-hidden="true" />
              <span className="note-text">
                <span className="note-title">
                  {n.title}
                  {!n.read && <span className="visually-hidden"> (unread)</span>}
                </span>
                <span className="note-message text-footnote text-secondary">{n.message}</span>
                {/* How long ago; the exact date and time on hover */}
                <time className="note-time text-caption text-secondary" dateTime={n.createdAt} title={formatDateTime(n.createdAt)}>
                  {timeAgo(n.createdAt)}
                </time>
              </span>
              <Icon name="chevron-right" size={16} className="note-chevron" />
            </button>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <Panel title="Recent notifications" className="home-notes" actions={<PanelLink to="/notifications">See all</PanelLink>}>
      {body}
    </Panel>
  );
}

// One notification, opened: who it's from, its subject, when, and the whole message
export function NotificationView({ note, onBack }) {
  const backRef = useRef(null);
  // Focus moves to Back, so keyboard users land in the opened notification and can return
  useEffect(() => {
    backRef.current?.focus();
  }, [note.id]);

  return (
    <article className="note-view" aria-labelledby="note-view-subject">
      <button ref={backRef} type="button" className="note-back" onClick={onBack}>
        <Icon name="chevron-left" size={16} />
        Back
      </button>

      <div className="note-view-from">
        <img src={logo} alt="" className="note-view-avatar" />
        <span className="note-view-sender">
          <span className="note-view-name">Advisely</span>
          <span className="text-footnote text-secondary">Automatic notification</span>
        </span>
        <time className="note-view-time text-footnote text-secondary" dateTime={note.createdAt}>
          {formatDateTime(note.createdAt)}
          <span className="note-view-ago">{timeAgo(note.createdAt)}</span>
        </time>
      </div>

      <h3 id="note-view-subject" className="note-view-subject">
        {note.title}
      </h3>
      <p className="note-view-message">{note.message}</p>
    </article>
  );
}
