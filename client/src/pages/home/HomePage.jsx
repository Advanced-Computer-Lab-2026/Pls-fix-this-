// The first page after login: what needs attention today, for each role. Students see today's
// classes, the term's deadlines, recent notices and their record; advisors and staff see counts of
// the students waiting on them, each a link to the list already filtered. Read-only: every action
// lives on its own page.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { timeAgo } from '../../lib/format.js';
import { useSession } from '../../session/SessionContext.jsx';
import { Icon } from '../../components/ui';
import { currentWeek, keyDatesOf, teachingWeeks } from './homeRules.js';
import { ROLE_LABELS } from '../../session/menu.js';
import { Card, CardSkeleton, RecentNotices, useCurrentTerm } from './HomeParts.jsx';
import { StudentHome } from './StudentHome.jsx';
import './home.css';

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
