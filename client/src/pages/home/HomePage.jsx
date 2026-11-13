// Every role's home page and landing page after sign-in (§16 wayfinding): who and when (welcome,
// today), where the semester stands (the current term and its coming deadlines), then the role's
// own counts and usual next steps. Each part loads on its own, so one slow or failed request
// doesn't blank the page.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { useSession } from '../../session/SessionContext.jsx';
import { Button, EmptyState, Icon, Panel, Skeleton } from '../../components/ui';
import { daysLeft, firstName, pickTerm, relativeDay, teachingProgress, termAfter, upcomingDates } from './homeRules.js';
import { DetailsPanel, NotificationsPanel, TodayPanel } from './StudentPanels.jsx';
import './home.css';

const todayFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

// The value of a settled request, or null if it failed
const valueOf = (result, pick) => (result.status === 'fulfilled' ? pick(result.value) ?? null : null);

// ---------- What each role sees under "At a glance" and "Quick actions" ----------
const ROLES = {
  administrator: {
    async stats() {
      // limit 1: only the totals are needed, not the rows
      const [students, advising, courses] = await Promise.allSettled([
        api.get('/students', { limit: 1 }),
        api.get('/students', { limit: 1, studentType: 'advising' }),
        api.get('/courses'),
      ]);
      return [
        { to: '/students', icon: 'students', label: 'Registered students', value: valueOf(students, (v) => v.pagination?.total) },
        {
          to: '/students?studentType=advising',
          icon: 'advisor',
          label: 'Advising students',
          value: valueOf(advising, (v) => v.pagination?.total),
        },
        { to: '/admin/courses', icon: 'courses', label: 'Courses in catalog', value: valueOf(courses, (v) => v.courses?.length) },
      ];
    },
    actions: [
      { to: '/admin/terms/new', icon: 'terms', label: 'New term' },
      { to: '/admin/courses/new', icon: 'plus', label: 'New course' },
      { to: '/admin/courses/import', icon: 'upload', label: 'Import courses' },
      { to: '/admin/offerings/new', icon: 'offerings', label: 'New offering' },
    ],
  },
  coordinator: {
    async stats() {
      const [students, advisors] = await Promise.allSettled([api.get('/students', { limit: 1 }), api.get('/advisors')]);
      return [
        { to: '/students', icon: 'students', label: 'Students', value: valueOf(students, (v) => v.pagination?.total) },
        { to: '/advisors', icon: 'advisors', label: 'Advisors', value: valueOf(advisors, (v) => v.data?.length) },
      ];
    },
    actions: [
      { to: '/students', icon: 'students', label: 'Students' },
      { to: '/advisors', icon: 'advisors', label: 'Advisors' },
      { to: '/templates', icon: 'templates', label: 'Templates' },
      { to: '/templates/assign', icon: 'assign', label: 'Assign students' },
    ],
  },
  advisor: {
    async stats() {
      const [students] = await Promise.allSettled([api.get('/advising/students')]);
      return [
        { to: '/advising', icon: 'students', label: 'Your advising students', value: valueOf(students, (v) => v.students?.length) },
      ];
    },
    actions: [{ to: '/advising', icon: 'students', label: 'Advising students' }],
  },
  student: {
    stats: null,
    actions: [
      { to: '/schedule', icon: 'terms', label: 'My schedule' },
      { to: '/schedule/courses', icon: 'courses', label: 'My courses' },
      { to: '/schedule/swap-groups', icon: 'swap', label: 'Swap groups' },
    ],
  },
  // Advisor and wallet are in the "Your details" box (StudentPanels.jsx)
  advisingStudent: {
    stats: null,
    actions: [
      { to: '/schedule', icon: 'terms', label: 'My schedule' },
      { to: '/schedule/courses', icon: 'courses', label: 'My courses' },
      { to: '/academic-history', icon: 'history', label: 'Academic history' },
      { to: '/transcript', icon: 'transcript', label: 'Transcript' },
      { to: '/preferences', icon: 'preferences', label: 'Preferences' },
    ],
  },
};

export function HomePage() {
  const { user, isAdvisingStudent } = useSession();
  const roleKey = user.role === 'student' ? (isAdvisingStudent ? 'advisingStudent' : 'student') : user.role;
  const role = ROLES[roleKey] ?? ROLES.student;
  const isAdmin = user.role === 'administrator';
  const isStudent = user.role === 'student';

  const [terms, setTerms] = useState({ loading: true });
  const [stats, setStats] = useState({ loading: Boolean(role.stats), items: [] });

  useEffect(() => {
    document.title = 'Home · Advisely';
    let cancelled = false;
    api
      .get('/academic-terms')
      .then(({ terms: list }) => {
        if (cancelled) return;
        const picked = pickTerm(list);
        // The term after the one on screen: for "Coming up", and (while a term runs) the "Next: ..." line
        const next = picked ? termAfter(list, picked.term) : null;
        setTerms({ loading: false, picked, next });
        return role.stats?.(picked?.term);
      })
      .catch(() => {
        if (cancelled) return undefined;
        setTerms({ loading: false, failed: true });
        return role.stats?.(null);
      })
      .then((items) => !cancelled && items && setStats({ loading: false, items }))
      .catch(() => !cancelled && setStats({ loading: false, items: [] }));
    return () => {
      cancelled = true;
    };
  }, [role]);

  return (
    <div className="home">
      <header className="home-welcome">
        <p className="home-date text-callout text-secondary">{todayFormat.format(new Date())}</p>
        <h1>Welcome back, {firstName(user.name)}</h1>
        {/* Students: the term in one line instead of a box */}
        {isStudent && <TermLine terms={terms} />}
      </header>

      {/* Staff: the usual next steps right under the welcome */}
      {!isStudent && <QuickActions actions={role.actions} />}

      {isStudent ? (
        // Two rows, each a wide card and a narrow one of the same height, so every card starts and
        // ends on the same lines: today's classes + what's coming up, then news + their details
        <div className="home-student">
          <TodayPanel />
          <DeadlinesPanel terms={terms} compact />
          <NotificationsPanel />
          <DetailsPanel />
        </div>
      ) : (
        <div className="home-grid">
          <TermPanel terms={terms} canManage={isAdmin} />
          <DeadlinesPanel terms={terms} />
        </div>
      )}

      {role.stats && (
        <section className="home-section" aria-labelledby="home-glance">
          <h2 id="home-glance" className="home-section-title">
            At a glance
          </h2>
          <div className="home-stats">
            {stats.loading
              ? [0, 1].map((i) => <StatSkeleton key={i} />)
              : stats.items.map((stat) => <Stat key={stat.label} {...stat} />)}
          </div>
        </section>
      )}

      {/* Students: their shortcuts at the end */}
      {isStudent && <QuickActions actions={role.actions} />}
    </div>
  );
}

// ---------- The term running now (or the next one) ----------
function QuickActions({ actions }) {
  return (
    <section className="home-section" aria-labelledby="home-actions">
      <h2 id="home-actions" className="home-section-title">
        Quick actions
      </h2>
      <div className="home-actions">
        {actions.map((action) => (
          <Button key={action.to} to={action.to} icon={action.icon}>
            {action.label}
          </Button>
        ))}
      </div>
    </section>
  );
}

// "Next: Spring 2026/2027 · starts 1 Feb 2027 · registration opens 10 Jan 2027"
function NextTermLine({ next, canManage }) {
  if (!next) {
    if (!canManage) return null;
    return (
      <p className="home-next-term text-callout">
        <Icon name="terms" size={16} />
        <span className="text-secondary">No next term yet.</span>
        <Link to="/admin/terms/new">Create it</Link>
      </p>
    );
  }
  // Opens the term's page (all its dates); administrators edit it from there with "Edit term"
  const name = <Link to={`/terms/${next._id}`}>{next.name}</Link>;
  return (
    <p className="home-next-term text-callout">
      <Icon name="terms" size={16} />
      <span className="text-secondary">Next:</span>
      {name}
      <span className="text-secondary">· starts {formatDate(next.startDate)}</span>
      {next.registrationStartDate && (
        <span className="text-secondary">· registration opens {formatDate(next.registrationStartDate)}</span>
      )}
    </p>
  );
}

// ---------- Students: the term in one line under the welcome ----------
// "Winter 2026/2027 · Week 8 of 16", or when the next term starts
function TermLine({ terms }) {
  if (terms.loading) return <Skeleton width="14rem" />;
  if (!terms.picked) return null;
  const { term, running } = terms.picked;
  const teaching = teachingProgress(term);
  let when = null;
  if (!running) when = `starts ${relativeDay(term.startDate)}`;
  else if (teaching.state === 'teaching') when = `Week ${teaching.week} of ${teaching.totalWeeks}`;
  else if (teaching.state === 'before') when = `teaching starts ${relativeDay(term.teachingStartDate)}`;
  else when = 'teaching has finished';

  return (
    <p className="home-term-line text-callout">
      <Icon name="terms" size={16} />
      <span className="home-term-line-name">{term.name}</span>
      <span className="home-term-line-sep" aria-hidden="true">
        ·
      </span>
      <span className="text-secondary">{when}</span>
    </p>
  );
}

// compact: just the term, its status and the teaching week; no percentage, no dates
function TermPanel({ terms, canManage, compact = false }) {
  if (terms.loading) {
    return (
      <Panel title="Current term" className="home-term">
        <Skeleton width="45%" height="1.5rem" />
        <div className="home-term-gap">
          <Skeleton width="100%" height="0.5rem" />
        </div>
        <Skeleton width="60%" />
      </Panel>
    );
  }
  if (terms.failed) {
    return (
      <Panel title="Current term" className="home-term">
        <p className="text-callout text-secondary">Couldn’t load the academic terms. Try reloading the page.</p>
      </Panel>
    );
  }
  if (!terms.picked) {
    return (
      <Panel title="Current term" className="home-term">
        <EmptyState
          icon="terms"
          title="No current or upcoming term"
          action={
            canManage && (
              <Button to="/admin/terms/new" variant="primary" icon="plus">
                Create a term
              </Button>
            )
          }
        >
          {canManage
            ? 'Students can’t be advised or scheduled until a term exists.'
            : 'The term’s dates will appear here once they are published.'}
        </EmptyState>
      </Panel>
    );
  }

  const { term, running } = terms.picked;
  const teaching = teachingProgress(term);

  return (
    <Panel
      title={running ? 'Current term' : 'Next term'}
      className="home-term"
      actions={
        canManage && (
          <Link to="/admin/terms" className="home-panel-link">
            All terms
            <Icon name="chevron-right" size={16} />
          </Link>
        )
      }
    >
      <div className="home-term-head">
        <p className="text-title1">{term.name}</p>
      </div>

      {running && teaching.state === 'teaching' && (
        <div className="home-progress">
          <div className="home-progress-text text-callout">
            <span>
              Week <strong className="tabular">{teaching.week}</strong> of {teaching.totalWeeks}
            </span>
          </div>
          <div
            className="home-progress-track"
            role="progressbar"
            aria-label="Teaching progress"
            aria-valuemin={0}
            aria-valuemax={teaching.totalWeeks}
            aria-valuenow={teaching.week}
          >
            <span className="home-progress-fill" style={{ '--progress': teaching.progress }} />
          </div>
        </div>
      )}
      {teaching.state === 'before' && (
        <p className="home-term-note text-callout">
          Teaching starts <strong>{relativeDay(term.teachingStartDate)}</strong>
          {compact ? '.' : `, on ${formatDate(term.teachingStartDate)}.`}
        </p>
      )}
      {running && teaching.state === 'after' && (
        <p className="home-term-note text-callout">
          {compact ? 'Teaching has finished.' : `Teaching has finished; the term ends on ${formatDate(term.endDate)}.`}
        </p>
      )}

      {!compact && (
        <dl className="home-term-dates text-footnote">
          <div>
            <dt>Term</dt>
            <dd>
              {formatDate(term.startDate)} – {formatDate(term.endDate)}
            </dd>
          </div>
          <div>
            <dt>Teaching</dt>
            <dd>
              {formatDate(term.teachingStartDate)} – {formatDate(term.teachingEndDate)}
            </dd>
          </div>
        </dl>
      )}

      {/* While a term runs: what comes after it, or (for administrators) a nudge to create it */}
      {!compact && running && <NextTermLine next={terms.next} canManage={canManage} />}
    </Panel>
  );
}

// ---------- The dates still ahead ----------
// The nearest three; "View all" (styled like "All terms") opens the Coming up page with every
// upcoming date of this term and the next one (real fields only)
const COMING_UP_LIMIT = 3;

function DeadlinesPanel({ terms, compact = false }) {
  const all = terms.picked ? upcomingDates(terms.picked.term, terms.next, new Date(), Infinity) : [];
  const deadlines = all.slice(0, COMING_UP_LIMIT);
  // How many more dates the Coming up page has beyond these three
  const more = all.length - deadlines.length;

  return (
    <Panel
      title="Coming up"
      className={`home-deadlines${compact ? ' is-compact' : ''}`}
      actions={
        terms.picked && (
          <Link to="/coming-up" className="home-panel-link">
            View all
            <Icon name="chevron-right" size={16} />
          </Link>
        )
      }
    >
      {terms.loading ? (
        <div className="home-deadline-list">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} width="80%" />
          ))}
        </div>
      ) : deadlines.length === 0 ? (
        <p className="text-callout text-secondary">No upcoming deadlines.</p>
      ) : (
        <ol className="home-deadline-list">
          {deadlines.map((d) => (
            <li key={d.key} className={`home-deadline${d.days <= 3 ? ' is-soon' : ''}`}>
              <span className="home-deadline-when">
                <span className="home-deadline-day tabular">{new Date(d.date).getDate()}</span>
                <span className="home-deadline-month">{new Date(d.date).toLocaleString('en-GB', { month: 'short' })}</span>
              </span>
              <span className="home-deadline-text">
                <span className="home-deadline-label">{d.label}</span>
                {/* Which term, for the next term's dates; days left (not on the compact student card) */}
                {(d.termName || !compact) && (
                  <span className="text-footnote text-secondary">
                    {[d.termName, !compact && daysLeft(d.date)].filter(Boolean).join(' · ')}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
      {/* The same link style as "View all": how many more dates there are */}
      {more > 0 && (
        <Link to="/coming-up" className="home-panel-link home-more-link">
          {more} more coming up
          <Icon name="chevron-right" size={16} />
        </Link>
      )}
    </Panel>
  );
}

// ---------- A count (or a short fact) you can click through ----------
// value: a number or amount shown large; text: a name or phrase, shown a little smaller
function Stat({ to, icon, label, value, text, detail }) {
  return (
    // One compact row: icon, the number with its label under it, and the arrow
    <Link to={to} className="home-stat">
      <span className="home-stat-icon">
        <Icon name={icon} size={18} />
      </span>
      <span className="home-stat-body">
        {text !== undefined ? (
          <span className="home-stat-text">{text ?? '—'}</span>
        ) : (
          <span className="home-stat-value tabular">{value ?? '—'}</span>
        )}
        <span className="home-stat-label">{label}</span>
        {detail && <span className="home-stat-detail text-footnote text-secondary">{detail}</span>}
      </span>
      <Icon name="chevron-right" size={16} className="home-stat-arrow" />
    </Link>
  );
}

function StatSkeleton() {
  return (
    <div className="home-stat" aria-hidden="true">
      <Skeleton width="1.125rem" height="1.125rem" radius="var(--radius-xs)" />
      <span className="home-stat-body">
        <Skeleton width="3rem" height="1.25rem" />
        <Skeleton width="60%" />
      </span>
    </div>
  );
}
