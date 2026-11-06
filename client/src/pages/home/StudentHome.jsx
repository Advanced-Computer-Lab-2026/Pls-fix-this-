// The student's Home: a charcoal cover filled with the courses they have passed (they light up
// pink around the pointer, like the sign-in page), their profile card, a row of record facts that
// each open their page, the menu as shortcut tiles, the term's next deadlines, then today's
// classes and the latest notifications. Read-only: every action lives on its own page.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatMoney, timeAgo } from '../../lib/format.js';
import { useSession } from '../../session/SessionContext.jsx';
import { menuFor } from '../../session/menu.js';
import { Icon, StatusBadge } from '../../components/ui';
import { WordBackground } from '../auth/WordBackground.jsx';
import { WORDS } from '../../data/words.js';
import { standingLabel, STUDENT_TYPE_LABELS } from '../students/studentFormat.js';
import { gpaText } from '../academic/academicFormat.js';
import { Card, CardSkeleton, RecentNotices, useCurrentTerm } from './HomeParts.jsx';
import {
  courseNamesOf,
  currentWeek,
  greetingFor,
  initialsOf,
  keyDatesOf,
  teachingWeeks,
  todaysClasses,
  upcomingClass,
} from './homeRules.js';
import './home.css';
import './studentHome.css';

// Below this many passed courses the field looks sparse, so it shows the GUC catalogue instead
const MIN_OWN_WORDS = 6;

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

// One fact about the student, as a row that opens the page it comes from
function FactRow({ to, icon, title, detail, highlight, testId }) {
  return (
    <li>
      <Link to={to} className={`sh-row ${highlight ? 'is-highlight' : ''}`} data-testid={testId}>
        <span className="sh-row-icon" aria-hidden="true">
          <Icon name={icon} size={18} />
        </span>
        <span className="sh-row-text">
          <span className="sh-row-title">{title}</span>
          {detail && <span className="sh-row-detail">{detail}</span>}
        </span>
        <Icon name="chevronRight" size={16} className="sh-row-arrow" />
      </Link>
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
  const upcoming = schedule ? upcomingClass(schedule, now) : null;
  const week = term ? currentWeek(term, now) : null;
  const weeks = term ? teachingWeeks(term) : null;
  const dates = term ? keyDatesOf(term, now, 3) : [];

  const ownCourses = useMemo(() => courseNamesOf(history?.completedCourses), [history]);
  const usesOwnCourses = ownCourses.length >= MIN_OWN_WORDS;
  const words = usesOwnCourses ? ownCourses : WORDS;

  const name = profile?.fullName ?? user.name;
  const shortcuts = menuFor(user.role, studentType).filter((item) => item.id !== 'home');
  const goodStanding = profile?.academicStanding === 'good_standing';

  return (
    <div className="page sh" data-testid="home-page">
      <article className="sh-card">
        <header className="sh-cover" data-testid="home-hero">
          <WordBackground words={words} className="sh-words" sweep />
          <div className="sh-cover-tags">
            {profile?.major && (
              <span className="sh-tag-dark">
                <Icon name="courses" size={15} />
                {profile.major}
              </span>
            )}
            <span className="sh-tag-dark">
              <span className="sh-dot" aria-hidden="true" />
              {STUDENT_TYPE_LABELS[studentType] ?? 'Student'} student
            </span>
          </div>
          <div className="sh-cover-term">
            <span className="sh-cover-term-name">{term ? term.name : term === null ? 'No term in progress' : ' '}</span>
            {week && weeks && (
              <span className="sh-cover-week tabular">
                Week {week} of {weeks}
              </span>
            )}
          </div>
          <p className="sh-cover-hint">
            {usesOwnCourses ? (
              <>
                <strong className="tabular">{ownCourses.length} courses</strong> passed so far · move your cursor over them
              </>
            ) : (
              <>GUC courses · move your cursor over them</>
            )}
          </p>
        </header>

        <div className="sh-body">
          <div className="sh-intro">
            <div className="sh-who">
              <span className="sh-avatar" aria-hidden="true">
                {initialsOf(name)}
                {goodStanding && (
                  <span className="sh-avatar-badge">
                    <Icon name="check" size={14} />
                  </span>
                )}
              </span>
              <p className="sh-greeting">
                {greetingFor(now)} · {new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(now)}
              </p>
              <h1 className="sh-name">{name}</h1>
              {profile && (
                <p className={`sh-meta ${goodStanding ? '' : 'is-warning'}`}>
                  Semester {profile.currentSemester} · {standingLabel(profile.academicStanding)}
                  {profile.studentId && <span className="tabular"> · ID {profile.studentId}</span>}
                </p>
              )}
              <p className="sh-summary">
                {schedule === undefined
                  ? 'Loading your day…'
                  : today.length > 0
                    ? `You have ${today.length} ${today.length === 1 ? 'class' : 'classes'} today, from ${today[0].startTime} to ${today[today.length - 1].endTime}.`
                    : schedule
                      ? 'No classes today.'
                      : 'Your schedule for this term is not ready yet.'}
              </p>
              {profile && (
                <ul className="sh-chips" aria-label="About you">
                  {profile.major && <li className="is-strong">{profile.major}</li>}
                  <li className="tabular">Semester {profile.currentSemester}</li>
                  {term && <li>{term.name}</li>}
                  {profile.assignedAdvisor && <li>Advisor: {profile.assignedAdvisor.fullName}</li>}
                </ul>
              )}
            </div>

            <ul className="sh-rows" data-testid="home-record">
              <FactRow
                to="/schedule"
                icon="calendar"
                highlight
                title={
                  <>
                    Schedule {profile?.scheduleStatus ? <StatusBadge status={profile.scheduleStatus} /> : null}
                  </>
                }
                detail={term ? term.name : 'No term in progress'}
                testId="home-row-schedule"
              />
              <FactRow
                to="/schedule"
                icon="history"
                title={upcoming ? `Next: ${upcoming.slot.courseCode} ${upcoming.slot.type.toLowerCase()}` : 'No upcoming classes'}
                detail={upcoming ? `${upcoming.when}, ${upcoming.slot.startTime} · Room ${upcoming.slot.room}` : 'Nothing in the next week'}
                testId="home-today"
              />
              {isAdvisingStudent && (
                <FactRow
                  to="/my-advisor"
                  icon="advisor"
                  title={profile?.assignedAdvisor?.fullName ?? 'No advisor yet'}
                  detail={profile?.assignedAdvisor ? 'Your advisor' : 'The coordinator assigns one'}
                  testId="home-advisor"
                />
              )}
              {isAdvisingStudent && (
                <FactRow
                  to="/wallet"
                  icon="wallet"
                  title={
                    wallet === undefined ? '…' : wallet ? (
                      <span className="tabular">{formatMoney(wallet.balance, wallet.currency)}</span>
                    ) : (
                      'Wallet not available'
                    )
                  }
                  detail="Wallet balance"
                  testId="home-wallet"
                />
              )}
              {isAdvisingStudent ? (
                <FactRow
                  to="/transcript"
                  icon="transcript"
                  title={<span className="tabular">GPA {history ? gpaText(history.student?.gpa) : '…'}</span>}
                  detail={history ? `${history.student?.completedHours ?? 0} credit hours completed` : 'From your transcript'}
                  testId="home-gpa"
                />
              ) : (
                <FactRow
                  to="/profile"
                  icon="profile"
                  title={standingLabel(profile?.academicStanding)}
                  detail="Academic standing"
                  testId="home-standing"
                />
              )}
            </ul>
          </div>

          <nav className="sh-actions" aria-label="Shortcuts">
            {shortcuts.map((item) => (
              <Link
                key={item.id}
                to={item.to}
                className={`sh-action ${item.id === 'preferences' ? 'is-featured' : ''}`}
                data-testid={`home-action-${item.id}`}
              >
                <Icon name={item.icon} size={20} />
                <span>{item.label}</span>
              </Link>
            ))}
          </nav>

          <section className="sh-dates" aria-labelledby="sh-dates-title" data-testid="home-dates">
            <h2 id="sh-dates-title" className="sh-heading">
              Coming up<span aria-hidden="true">.</span>
            </h2>
            {term === undefined ? (
              <CardSkeleton lines={2} />
            ) : dates.length === 0 ? (
              <p className="muted">No upcoming deadlines this term.</p>
            ) : (
              <ul className="sh-date-cards">
                {dates.map((date) => (
                  <li key={date.key} className={`sh-date-card ${date.soon ? 'is-soon' : ''}`}>
                    <span className="sh-date-mark tabular" aria-hidden="true">
                      {new Intl.DateTimeFormat('en-GB', { day: 'numeric' }).format(date.date)}
                    </span>
                    <span className="sh-date-month">{new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(date.date)}</span>
                    <strong className="sh-date-label">{date.label}</strong>
                    <span className="sh-date-when">{timeAgo(date.date)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </article>

      <div className="sh-lower">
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
              {upcoming && (
                <p className="muted">
                  Next: {upcoming.when} {upcoming.slot.startTime}, {upcoming.slot.courseCode} {upcoming.slot.type.toLowerCase()} in{' '}
                  {upcoming.slot.room}
                </p>
              )}
            </div>
          )}
        </Card>

        <Card title="Recent notifications" to="/notifications" testId="home-notices">
          <RecentNotices />
        </Card>
      </div>
    </div>
  );
}
