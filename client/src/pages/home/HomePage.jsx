// The first page after login: what needs attention today, for each role. Students see today's
// classes, the term's deadlines, recent notices and their record; advisors and staff see counts of
// the students waiting on them, each a link to the list already filtered. Read-only: every action
// lives on its own page.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatMoney, timeAgo } from '../../lib/format.js';
import { useSession } from '../../session/SessionContext.jsx';
import { useNotifications } from '../notifications/NotificationsContext.jsx';
import { Icon, StatusBadge } from '../../components/ui';
import { standingLabel } from '../students/studentFormat.js';
import { currentWeek, keyDatesOf, nextClass, teachingWeeks, todaysClasses } from './homeRules.js';
import { ROLE_LABELS } from '../../session/menu.js';
import './home.css';

// The ongoing term, else the next one to start; null when the list fails or is empty
function useCurrentTerm() {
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

// The ink band at the top of Home: who you are, today's date, and how far into the term it is
function HomeHeader({ name, term }) {
  const { user } = useSession();
  const week = term ? currentWeek(term) : null;
  const weeks = term ? teachingWeeks(term) : null;
  return (
    <header className="home-hero" data-testid="home-hero">
      <div className="home-hero-greeting">
        <p className="home-hero-meta">
          {ROLE_LABELS[user.role] ?? user.role} · {new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())}
        </p>
        <h1>Welcome back, {name.split(' ')[0]}</h1>
      </div>
      <div className="home-hero-term">
        <p className="home-hero-term-name">{term ? term.name : 'No term in progress'}</p>
        {week && weeks ? (
          <>
            <p className="home-hero-week tabular">
              Teaching week {week} of {weeks}
            </p>
            <div className="home-hero-progress" role="progressbar" aria-label="Teaching weeks done" aria-valuemin={0} aria-valuemax={weeks} aria-valuenow={week}>
              <span style={{ transform: `scaleX(${Math.min(week / weeks, 1)})` }} />
            </div>
          </>
        ) : (
          <p className="home-hero-week">{term ? 'Teaching has not started yet' : 'The next term appears here once it is created'}</p>
        )}
      </div>
    </header>
  );
}

// A titled box with an optional "View all" link in its corner
function Card({ title, to, linkLabel = 'View all', children, className = '', testId }) {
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

function CardSkeleton({ lines = 3 }) {
  return (
    <div className="home-skeleton" aria-hidden="true">
      {Array.from({ length: lines }, (_, index) => (
        <span key={index} className="datatable-skeleton" style={{ '--skeleton-width': `${90 - index * 18}%` }} />
      ))}
    </div>
  );
}

function KeyDates({ term }) {
  if (term === undefined) return <CardSkeleton />;
  const dates = term ? keyDatesOf(term) : [];
  if (dates.length === 0) return <p className="muted">No upcoming deadlines this term.</p>;
  return (
    <ul className="home-dates">
      {dates.map((date) => (
        <li key={date.key} className={date.soon ? 'is-soon' : undefined}>
          <span className="home-date-day tabular">
            <span>{new Intl.DateTimeFormat('en-GB', { day: 'numeric' }).format(date.date)}</span>
            <span>{new Intl.DateTimeFormat('en-GB', { month: 'short' }).format(date.date)}</span>
          </span>
          <span className="home-date-text">
            <span>{date.label}</span>
            <span className="muted">{timeAgo(date.date)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function RecentNotices() {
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

// A number that opens the list it counts
function Stat({ label, value, to, tone, hint }) {
  const body = (
    <>
      <span className="home-stat-value tabular">{value ?? '–'}</span>
      <span className="home-stat-label">{label}</span>
      {hint && <span className="home-stat-hint">{hint}</span>}
    </>
  );
  return to ? (
    <Link to={to} className={`home-stat ${tone ? `home-stat-${tone}` : ''}`}>
      {body}
    </Link>
  ) : (
    <div className={`home-stat ${tone ? `home-stat-${tone}` : ''}`}>{body}</div>
  );
}

function StudentHome() {
  const { user, profile, isAdvisingStudent } = useSession();
  const term = useCurrentTerm();
  const [schedule, setSchedule] = useState(undefined);
  const [wallet, setWallet] = useState(undefined);

  useEffect(() => {
    if (!term) {
      if (term === null) setSchedule(null);
      return undefined;
    }
    let cancelled = false;
    api
      .get('/schedules/me', { termId: term._id })
      .then((data) => !cancelled && setSchedule(data.schedule))
      .catch(() => !cancelled && setSchedule(null));
    return () => {
      cancelled = true;
    };
  }, [term]);

  useEffect(() => {
    if (!isAdvisingStudent) return undefined;
    let cancelled = false;
    api
      .get('/wallets/me')
      .then((data) => !cancelled && setWallet(data))
      .catch(() => !cancelled && setWallet(null));
    return () => {
      cancelled = true;
    };
  }, [isAdvisingStudent]);

  const today = schedule ? todaysClasses(schedule) : [];
  const next = schedule && today.length === 0 ? nextClass(schedule) : null;

  return (
    <div className="page" data-testid="home-page">
      <HomeHeader name={user.name} term={term} />

      <div className="home-grid">
        <div className="home-main">
          <Card title="Today's classes" to="/schedule" linkLabel="Full schedule" testId="home-today">
            {schedule === undefined ? (
              <CardSkeleton lines={2} />
            ) : today.length > 0 ? (
              <ol className="home-classes">
                {today.map((slot) => (
                  <li key={slot.slotId}>
                    <span className="home-class-time tabular">
                      {slot.startTime}
                      <span className="muted">{slot.endTime}</span>
                    </span>
                    <span className={`home-class-bar home-class-${slot.type.toLowerCase()}`} aria-hidden="true" />
                    <span className="home-class-body">
                      <span className="home-class-title">
                        <span className="tabular">{slot.courseCode}</span> {slot.courseName}
                      </span>
                      <span className="muted">
                        {slot.type} {slot.groupNumber} · Room {slot.room}
                        {slot.instructor ? ` · ${slot.instructor}` : ''}
                      </span>
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="home-empty">
                <p>No classes today.</p>
                {next && (
                  <p className="muted">
                    Next: {next.dayName} {next.slot.startTime}, {next.slot.courseCode} {next.slot.type.toLowerCase()} in {next.slot.room}
                  </p>
                )}
                {!schedule && <p className="muted">Your schedule for this term is not ready yet.</p>}
              </div>
            )}
          </Card>

          <Card title="Recent notifications" to="/notifications" testId="home-notices">
            <RecentNotices />
          </Card>
        </div>

        <aside className="home-side">
          <Card title="Your record" to="/profile" linkLabel="Profile" testId="home-record">
            {profile ? (
              <dl className="home-facts">
                <div>
                  <dt>Major</dt>
                  <dd>{profile.major}</dd>
                </div>
                <div>
                  <dt>Semester</dt>
                  <dd className="tabular">{profile.currentSemester}</dd>
                </div>
                <div>
                  <dt>Standing</dt>
                  <dd className={profile.academicStanding === 'probation' ? 'home-warning' : undefined}>{standingLabel(profile.academicStanding)}</dd>
                </div>
                <div>
                  <dt>Schedule</dt>
                  <dd>{profile.scheduleStatus ? <StatusBadge status={profile.scheduleStatus} /> : '—'}</dd>
                </div>
              </dl>
            ) : (
              <CardSkeleton />
            )}
          </Card>

          {isAdvisingStudent && (
            <Card title="Your advisor" to="/my-advisor" linkLabel="Details" testId="home-advisor">
              {profile?.assignedAdvisor ? (
                <div className="home-person">
                  <span className="shell-avatar" aria-hidden="true">
                    {profile.assignedAdvisor.fullName
                      .split(' ')
                      .map((part) => part[0])
                      .slice(0, 2)
                      .join('')}
                  </span>
                  <span>
                    <span className="home-person-name">{profile.assignedAdvisor.fullName}</span>
                    <a href={`mailto:${profile.assignedAdvisor.gucEmail}`}>{profile.assignedAdvisor.gucEmail}</a>
                  </span>
                </div>
              ) : (
                <p className="muted">No advisor assigned yet. The coordinator assigns one.</p>
              )}
            </Card>
          )}

          {isAdvisingStudent && (
            <Card title="Wallet" to="/wallet" linkLabel="Transactions" testId="home-wallet">
              {wallet === undefined ? (
                <CardSkeleton lines={1} />
              ) : wallet ? (
                <p className="home-money tabular">{formatMoney(wallet.balance, wallet.currency)}</p>
              ) : (
                <p className="muted">Wallet not available.</p>
              )}
            </Card>
          )}

          <Card title="Key dates" testId="home-dates">
            <KeyDates term={term} />
          </Card>
        </aside>
      </div>
    </div>
  );
}

// One request per count: the server filters and returns the total, so nothing is capped at a page
function useCounts(queries) {
  const [counts, setCounts] = useState({});
  const key = JSON.stringify(queries);
  useEffect(() => {
    let cancelled = false;
    const entries = JSON.parse(key);
    Promise.all(
      entries.map(([name, path, query]) =>
        api
          .get(path, { ...query, limit: 1 })
          .then((result) => [name, result.pagination?.total ?? (result.students ?? result.data ?? []).length])
          .catch(() => [name, null])
      )
    ).then((pairs) => !cancelled && setCounts(Object.fromEntries(pairs)));
    return () => {
      cancelled = true;
    };
  }, [key]);
  return counts;
}

const listLink = (base, query) => `${base}?${new URLSearchParams(query)}`;

function AdvisorHome() {
  const { user } = useSession();
  const term = useCurrentTerm();
  const [students, setStudents] = useState(undefined);

  useEffect(() => {
    let cancelled = false;
    api
      .get('/advising/students', { advisor: user.id })
      .then((data) => !cancelled && setStudents(data.students ?? []))
      .catch(() => !cancelled && setStudents([]));
    return () => {
      cancelled = true;
    };
  }, [user.id]);

  const mine = students ?? [];
  const waiting = mine.filter((s) => /advisor/i.test(s.blockingStep));
  const requests = mine.filter((s) => s.pendingRequestTypes?.length > 0);
  const probation = mine.filter((s) => s.academicStanding === 'probation');
  const loading = students === undefined;
  const mineLink = listLink('/advising', { advisor: user.id });

  return (
    <div className="page" data-testid="home-page">
      <HomeHeader name={user.name} term={term} />

      <div className="home-stats">
        <Stat label="Assigned students" value={loading ? null : mine.length} to={mineLink} />
        <Stat label="Waiting on you" value={loading ? null : waiting.length} to={mineLink} tone={waiting.length ? 'attention' : undefined} />
        <Stat label="Open requests" value={loading ? null : requests.length} to={mineLink} tone={requests.length ? 'attention' : undefined} />
        <Stat label="On probation" value={loading ? null : probation.length} to={mineLink} />
      </div>

      <div className="home-grid">
        <div className="home-main">
          <Card title="Waiting on you" to={mineLink} linkLabel="All my students" testId="home-queue">
            {loading ? (
              <CardSkeleton />
            ) : waiting.length === 0 ? (
              <p className="muted">Nothing is waiting on you. Students who need a draft or a reply show up here.</p>
            ) : (
              <ul className="home-queue">
                {waiting.slice(0, 6).map((student) => (
                  <li key={student.id}>
                    <Link to={`/advising/${student.id}`}>
                      <span className="home-queue-name">{student.fullName}</span>
                      <span className="muted tabular">
                        {student.studentId} · {student.major} {student.currentSemester}
                      </span>
                    </Link>
                    <span className="home-queue-step">{student.blockingStep}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <aside className="home-side">
          <Card title="Key dates" testId="home-dates">
            <KeyDates term={term} />
          </Card>
          <Card title="Recent notifications" to="/notifications" testId="home-notices">
            <RecentNotices />
          </Card>
        </aside>
      </div>
    </div>
  );
}

function StaffHome() {
  const { user } = useSession();
  const isAdmin = user.role === 'administrator';
  const term = useCurrentTerm();
  const [blockingSteps, setBlockingSteps] = useState([]);
  const [offerings, setOfferings] = useState(undefined);

  useEffect(() => {
    let cancelled = false;
    api
      .get('/students/filter-options')
      .then(({ data }) => !cancelled && setBlockingSteps(data.blockingSteps ?? []))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!isAdmin || !term) return undefined;
    let cancelled = false;
    api
      .get('/course-offerings', { termId: term._id })
      .then((data) => !cancelled && setOfferings(data.offerings ?? []))
      .catch(() => !cancelled && setOfferings([]));
    return () => {
      cancelled = true;
    };
  }, [isAdmin, term]);

  // The steps that wait on the coordinator, each counted on its own
  const coordinatorSteps = blockingSteps.filter((step) => /coordinator/i.test(step));
  const counts = useCounts([
    ['all', '/students', {}],
    ['probation', '/students', { academicStanding: 'probation' }],
    ['inactive', '/students', { accountStatus: 'inactive' }],
    ...coordinatorSteps.map((step) => [step, '/students', { blockingStep: step }]),
  ]);
  const waitingTotal = coordinatorSteps.reduce((sum, step) => sum + (counts[step] ?? 0), 0);
  const drafts = offerings?.filter((o) => o.status !== 'published') ?? [];

  return (
    <div className="page" data-testid="home-page">
      <HomeHeader name={user.name} term={term} />

      <div className="home-stats">
        <Stat label="Students" value={counts.all} to="/students" />
        <Stat
          label="Waiting on the coordinator"
          value={coordinatorSteps.length ? waitingTotal : null}
          to={coordinatorSteps[0] ? listLink('/students', { blockingStep: coordinatorSteps[0] }) : '/students'}
          tone={waitingTotal ? 'attention' : undefined}
        />
        <Stat label="On probation" value={counts.probation} to={listLink('/students', { academicStanding: 'probation' })} />
        {isAdmin ? (
          <Stat
            label="Draft offerings"
            value={offerings === undefined ? null : drafts.length}
            hint={term?.name}
            to={term ? listLink('/admin/offerings', { termId: term._id }) : '/admin/offerings'}
            tone={drafts.length ? 'attention' : undefined}
          />
        ) : (
          <Stat label="Inactive accounts" value={counts.inactive} to={listLink('/students', { accountStatus: 'inactive' })} />
        )}
      </div>

      <div className="home-grid">
        <div className="home-main">
          <Card title="Students waiting on the coordinator" to="/students" linkLabel="All students" testId="home-queue">
            {coordinatorSteps.length === 0 ? (
              <CardSkeleton />
            ) : (
              <ul className="home-steps">
                {coordinatorSteps.map((step) => (
                  <li key={step} className={counts[step] ? undefined : 'is-zero'}>
                    <Link to={listLink('/students', { blockingStep: step })}>
                      <span>{step}</span>
                      <span className="home-step-count tabular">{counts[step] ?? '–'}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Shortcuts" testId="home-shortcuts">
            <ul className="home-shortcuts">
              {(isAdmin
                ? [
                    { to: '/admin/offerings/new', icon: 'plus', label: 'New course offering' },
                    { to: '/admin/courses/import', icon: 'download', label: 'Import courses from CSV' },
                    { to: '/admin/terms/new', icon: 'calendar', label: 'New academic term' },
                    { to: '/admin/accounts', icon: 'accounts', label: 'Manage accounts' },
                  ]
                : [
                    { to: '/templates/assign', icon: 'assign', label: 'Assign students to groups' },
                    { to: '/templates', icon: 'templates', label: 'Schedule templates' },
                    { to: '/advisors', icon: 'advisors', label: 'Manage advisors' },
                    { to: '/students', icon: 'students', label: 'Find a student' },
                  ]
              ).map((shortcut) => (
                <li key={shortcut.to}>
                  <Link to={shortcut.to}>
                    <Icon name={shortcut.icon} size={18} />
                    {shortcut.label}
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </div>
        <aside className="home-side">
          <Card title="Key dates" to={isAdmin && term ? `/admin/terms/${term._id}` : undefined} linkLabel="Edit term" testId="home-dates">
            <KeyDates term={term} />
          </Card>
          <Card title="Recent notifications" to="/notifications" testId="home-notices">
            <RecentNotices />
          </Card>
        </aside>
      </div>
    </div>
  );
}

export function HomePage() {
  const { user } = useSession();
  if (user.role === 'student') return <StudentHome />;
  if (user.role === 'advisor') return <AdvisorHome />;
  return <StaffHome />;
}
