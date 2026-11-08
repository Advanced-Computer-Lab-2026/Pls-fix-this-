// The student's Home, portal style: a campus hero with the term and the greeting, one large tile
// for this term's main task and its deadline, the advising student's record numbers, the next
// class on a later day and the term's other deadlines as cards, then today's classes, the latest
// notifications and the student's status. Each fact appears once; pages are reached from the menu.
// Read-only: every action lives on its own page.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDate, formatMoney, timeAgo } from '../../lib/format.js';
import { useSession } from '../../session/SessionContext.jsx';
import { Icon, StatusBadge } from '../../components/ui';
import campusPhoto from '../../assets/guc-campus.jpg';
import { standingLabel, STUDENT_TYPE_LABELS } from '../students/studentFormat.js';
import { gpaText } from '../academic/academicFormat.js';
import { Card, CardSkeleton, RecentNotices, useCurrentTerm } from './HomeParts.jsx';
import { currentWeek, greetingFor, keyDatesOf, teachingWeeks, todaysClasses, upcomingClass } from './homeRules.js';
import './home.css';
import './studentHome.css';

// GET a path once per key; undefined while loading, null when it fails or is skipped
function useFetch(path, query, enabled = true) {
  const [data, setData] = useState(undefined);
  const key = enabled && path ? `${path}?${JSON.stringify(query ?? {})}` : null;
  useEffect(() => {
    if (!key) {
      setData(enabled ? undefined : null);
      return undefined;
    }
    let cancelled = false;
    setData(undefined);
    api
      .get(path, query)
      .then((result) => !cancelled && setData(result))
      .catch(() => !cancelled && setData(null));
    return () => {
      cancelled = true;
    };
    // key already holds path and query
  }, [key, enabled]);
  return data;
}

// The compact mint card under the hero: this term's main task and its deadline
function TaskTile({ to, eyebrow, title, text, testId }) {
  return (
    <Link to={to} className="ph-tile" data-testid={testId}>
      <span className="ph-tile-text-block">
        <span className="ph-tile-eyebrow">{eyebrow}</span>
        <span className="ph-tile-title">{title}</span>
        {text && <span className="ph-tile-text">{text}</span>}
      </span>
      <span className="ph-tile-arrow" aria-hidden="true">
        <Icon name="chevronRight" size={16} />
      </span>
    </Link>
  );
}

// One status pill in the hero, under the greeting: a tick when all is well, "!" when it needs attention
function StatusItem({ ok, children }) {
  return (
    <li className={ok ? undefined : 'is-attention'}>
      <span className="ph-badge-mark" aria-hidden="true">
        {ok ? <Icon name="check" size={12} /> : '!'}
      </span>
      {children}
    </li>
  );
}

export function StudentHome() {
  const { user, profile, studentType, isAdvisingStudent } = useSession();
  const term = useCurrentTerm();
  const scheduleData = useFetch(term ? '/schedules/me' : null, term ? { termId: term._id } : undefined, term !== null);
  const wallet = useFetch('/wallets/me', undefined, isAdvisingStudent);
  const history = useFetch(
    profile?.studentId ? `/academic-records/${encodeURIComponent(profile.studentId)}/history` : null,
    undefined,
    isAdvisingStudent && Boolean(profile?.studentId)
  );

  const schedule = scheduleData === undefined ? undefined : scheduleData?.schedule ?? null;
  const now = new Date();
  const today = schedule ? todaysClasses(schedule, now) : [];
  // Today's classes are listed further down, so the card only shows a class on a later day
  const upcoming = schedule ? upcomingClass(schedule, now) : null;
  const nextDayClass = upcoming && upcoming.when !== 'Today' ? upcoming : null;
  const week = term ? currentWeek(term, now) : null;
  const weeks = term ? teachingWeeks(term) : null;
  // The mint tile already shows its own deadline, so the cards skip that one
  const tileDeadline = isAdvisingStudent ? 'advisingDeadline' : 'swapDeadline';
  const dates = term ? keyDatesOf(term, now).filter((date) => date.key !== tileDeadline) : [];

  const name = profile?.fullName ?? user.name;
  const goodStanding = profile?.academicStanding === 'good_standing';

  // Only the advising student's record has numbers that appear nowhere else on Home
  const stats = isAdvisingStudent
    ? [
        { label: 'Semester', value: profile?.currentSemester ?? '–' },
        { label: 'Cumulative GPA', value: history === undefined ? '…' : gpaText(history?.student?.gpa) },
        { label: 'Hours completed', value: history === undefined ? '…' : (history?.student?.completedHours ?? '–') },
        {
          label: 'Wallet',
          value: wallet === undefined ? '…' : wallet ? formatMoney(wallet.balance, wallet.currency) : 'Not available',
        },
      ]
    : null;

  return (
    <div className="page ph" data-testid="home-page">
      <section className="ph-hero" data-testid="home-hero">
        <div className="ph-hero-photo" aria-hidden="true">
          <img src={campusPhoto} alt="" decoding="async" />
        </div>
        <div className="ph-hero-inner">
          <p className="ph-eyebrow">
            {term ? term.name : term === null ? 'No term in progress' : ' '}
            {week && weeks && <span className="tabular"> · Week {week} of {weeks}</span>}
          </p>
          <h1 className="ph-title">
            {greetingFor(now)}, {name.split(' ')[0]}.
          </h1>
          {profile && (
            <ul className="ph-badges" aria-label="Your status" data-testid="home-status">
              <StatusItem ok>{STUDENT_TYPE_LABELS[studentType] ?? 'Student'} student</StatusItem>
              <StatusItem ok={goodStanding}>{standingLabel(profile.academicStanding)}</StatusItem>
              {isAdvisingStudent && (
                <StatusItem ok={Boolean(profile.assignedAdvisor)}>
                  {profile.assignedAdvisor ? `Advisor: ${profile.assignedAdvisor.fullName}` : 'No advisor assigned yet'}
                </StatusItem>
              )}
              {profile.scheduleStatus && (
                <li className="ph-badge-schedule">
                  Schedule <StatusBadge status={profile.scheduleStatus} />
                </li>
              )}
            </ul>
          )}
        </div>
      </section>

      <div className="ph-tiles">
        {isAdvisingStudent ? (
          <TaskTile
            to="/preferences"
            eyebrow="Scheduling preferences"
            title="Tell your advisor how you want your week"
            text={term?.advisingDeadline ? `Advising deadline: ${formatDate(term.advisingDeadline)}` : null}
            testId="home-tile-preferences"
          />
        ) : (
          <TaskTile
            to="/schedule/swap-groups"
            eyebrow="Swap groups"
            title="Change a tutorial or lab group"
            text={term?.swapDeadline ? `Group swap deadline: ${formatDate(term.swapDeadline)}` : null}
            testId="home-tile-swap"
          />
        )}
      </div>

      {stats && (
        <dl className="ph-stats" data-testid="home-record">
          {stats.map((stat) => (
            <div key={stat.label}>
              <dt>{stat.label}</dt>
              <dd className="tabular">{stat.value}</dd>
            </div>
          ))}
        </dl>
      )}

      {/* Today's classes and notifications in the wide centre; the next class (on a later day) on
          the left and the term's deadlines on the right, as narrow side columns */}
      <div className={`ph-board ${nextDayClass ? '' : 'no-left'}`}>
        <div className="ph-center">
          <Card title="Today's classes" to="/schedule" linkLabel="Full schedule" testId="home-classes">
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
                {!schedule && <p className="muted">Your schedule for this term is not ready yet.</p>}
              </div>
            )}
          </Card>
  
          <Card title="Recent notifications" to="/notifications" testId="home-notices">
            <RecentNotices />
          </Card>
        </div>
  
        {nextDayClass && (
          <aside className="ph-side ph-side-left" aria-labelledby="ph-next-title">
            <h2 id="ph-next-title" className="ph-side-title">
              Next class
            </h2>
            <Link
              to={`/schedule/courses/${encodeURIComponent(nextDayClass.slot.courseCode)}?termId=${term._id}`}
              className="ph-card"
              data-testid="home-next-class"
            >
              <span className="ph-card-photo">
                <img src={campusPhoto} alt="" decoding="async" />
                <span className="ph-card-label">
                  {nextDayClass.slot.type} · {nextDayClass.when}
                </span>
              </span>
              <span className="ph-card-body">
                <strong className="ph-card-title">
                  <span className="tabular">{nextDayClass.slot.courseCode}</span> · {nextDayClass.slot.courseName}
                </strong>
                <span className="ph-card-text">
                  {nextDayClass.slot.startTime}–{nextDayClass.slot.endTime} · Room {nextDayClass.slot.room}
                  {nextDayClass.slot.instructor ? ` · ${nextDayClass.slot.instructor}` : ''}
                </span>
                <span className="ph-card-action">See details →</span>
              </span>
            </Link>
          </aside>
        )}
  
        <aside className="ph-side ph-side-right" aria-labelledby="ph-dates-title" data-testid="home-dates">
          <h2 id="ph-dates-title" className="ph-side-title">
            Coming up
          </h2>
          {term === undefined ? (
            <CardSkeleton lines={2} />
          ) : dates.length === 0 ? (
            <p className="muted">No deadlines coming up.</p>
          ) : (
            <ul className="ph-dates">
              {dates.map((date) => (
                <li key={date.key} className={date.soon ? 'is-soon' : undefined}>
                  <span className="ph-date-day tabular" aria-hidden="true">
                    {new Intl.DateTimeFormat('en-GB', { day: 'numeric' }).format(date.date)}
                    <span>{new Intl.DateTimeFormat('en-GB', { month: 'short' }).format(date.date)}</span>
                  </span>
                  <span className="ph-date-text">
                    <strong>{date.label}</strong>
                    <span>
                      {new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(date.date)} ·{' '}
                      {timeAgo(date.date)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}
