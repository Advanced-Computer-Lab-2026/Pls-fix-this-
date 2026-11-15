// Req 3: the signed-in user's own profile, with everything the system knows about them for their
// role (§16 wayfinding: each figure links to where it comes from).
//   Students: identity, studies, schedule status and courses; advising students also their advisor,
//             GPA and completed hours, and wallet balance.
//   Advisors: their advising students and the slot-change requests waiting on them.
//   Coordinators: the requests waiting for a decision.
//   Administrators: the size of the system (accounts, students, courses).
// Every extra figure is loaded on its own and simply left out if it can't be loaded.
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatMoney } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useSession } from '../../session/SessionContext.jsx';
import { ROLE_LABELS } from '../../session/menu.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, DescriptionList, Icon, Notice, Panel, Skeleton, StatusBadge } from '../../components/ui';
import { gpaText, standingLabel, studentTypeLabel } from '../students/studentFormat.js';
import './account.css';

const initials = (name = '') =>
  name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((p, i, all) => (i === 0 || i === all.length - 1 ? p[0] : ''))
    .join('')
    .toUpperCase();

// A figure that might fail to load: null when it isn't there, so its tile is left out
const optional = (promise) => promise.catch(() => null);

// One figure that opens the page it comes from
function Figure({ value, label, to }) {
  const body = (
    <>
      <span className="figure-value">{value ?? '—'}</span>
      <span className="figure-label">
        {label}
        {to && <Icon name="chevron-right" size={14} />}
      </span>
    </>
  );
  return to ? (
    <Link to={to} className="figure profile-figure">
      {body}
    </Link>
  ) : (
    <div className="figure profile-figure">{body}</div>
  );
}

// The extra figures for each role, loaded together
function loadFigures(role, profile, userId) {
  if (role === 'student') {
    const advising = profile.studentType === 'advising';
    return Promise.all([
      optional(api.get('/schedules/me/courses')),
      advising ? optional(api.get(`/academic-records/${profile.studentId}/history`)) : null,
      advising ? optional(api.get('/wallets/me')) : null,
    ]).then(([courses, history, wallet]) => ({ courses, history, wallet }));
  }
  if (role === 'advisor') {
    return Promise.all([
      optional(api.get('/advising/students', { advisor: userId }).then((d) => d.students)),
      optional(api.get('/slot-change-requests', { status: 'Pending' }).then((d) => d.requests)),
      optional(api.get('/extra-hours-requests/mine').then((d) => d.data ?? [])),
    ]).then(([students, slotChanges, extraHours]) => ({ students, slotChanges, extraHours }));
  }
  if (role === 'coordinator') {
    return Promise.all([
      optional(api.get('/slot-change-requests', { status: 'Pending' }).then((d) => d.requests)),
      optional(api.get('/mandatory-removals', { status: 'Pending' }).then((d) => d.removalRequests)),
      optional(api.get('/extra-hours-requests', { decision: 'Pending', limit: 1 }).then((d) => d.pagination?.total)),
      optional(api.get('/advisors').then((d) => d.data)),
    ]).then(([slotChanges, removals, extraHours, advisors]) => ({ slotChanges, removals, extraHours, advisors }));
  }
  if (role === 'administrator') {
    return Promise.all([
      optional(api.get('/users', { limit: 1 }).then((d) => d.total)),
      optional(api.get('/students', { limit: 1 }).then((d) => d.pagination?.total)),
      optional(api.get('/courses').then((d) => d.courses.length)),
      optional(api.get('/academic-terms').then((d) => d.terms.length)),
    ]).then(([accounts, students, courses, terms]) => ({ accounts, students, courses, terms }));
  }
  return Promise.resolve({});
}

export function ProfilePage() {
  const { user } = useSession();
  const { data: profile, error } = useLoad(() => api.get('/users/me/profile').then((d) => d.profile), []);
  const { data: figures } = useLoad(() => (profile ? loadFigures(profile.role, profile, user.id) : null), [profile]);
  const student = profile?.role === 'student';
  const advising = profile?.studentType === 'advising';

  return (
    <>
      <PageHeader title="Profile" subtitle="Your account and everything linked to it." />
      {error && <Notice tone="danger">{error.message}</Notice>}
      <div className="stack">
        <Panel>
          <div className="profile-head">
            <span className="profile-avatar" aria-hidden="true">
              {profile ? initials(profile.fullName) : ''}
            </span>
            <div className="stack-xs">
              {profile ? <h2 className="text-title2">{profile.fullName}</h2> : <Skeleton width="12rem" height="1.5rem" />}
              {profile && (
                <span className="inline">
                  <Badge tone="accent">{ROLE_LABELS[profile.role] ?? profile.role}</Badge>
                  {student && <Badge>{studentTypeLabel(profile.studentType)}</Badge>}
                  <a href={`mailto:${profile.gucEmail}`} className="text-callout">
                    {profile.gucEmail}
                  </a>
                </span>
              )}
            </div>
          </div>
        </Panel>

        <Panel title="Account">
          {!profile ? (
            <Skeleton width="60%" />
          ) : (
            <DescriptionList
              items={[
                { label: 'Full name', value: profile.fullName },
                { label: 'GUC email', value: profile.gucEmail },
                { label: 'Role', value: ROLE_LABELS[profile.role] ?? profile.role },
                { label: 'Account', value: <Badge tone="success">Active</Badge> },
              ]}
            />
          )}
        </Panel>

        {student && (
          <div className="split">
            <Panel title="Studies">
              <DescriptionList
                columns={2}
                items={[
                  { label: 'Student ID', value: <span className="tabular">{profile.studentId}</span> },
                  { label: 'Student type', value: studentTypeLabel(profile.studentType) },
                  { label: 'Major', value: profile.major },
                  { label: 'Semester', value: profile.currentSemester },
                  { label: 'Academic standing', value: <Badge tone={profile.academicStanding === 'probation' ? 'warning' : 'success'}>{standingLabel(profile.academicStanding)}</Badge> },
                  { label: 'Schedule status', value: <StatusBadge status={profile.scheduleStatus} /> },
                ]}
              />
            </Panel>
            {advising ? (
              <Panel title="Advisor">
                {profile.assignedAdvisor ? (
                  <div className="stack-xs">
                    <strong>{profile.assignedAdvisor.fullName}</strong>
                    <a href={`mailto:${profile.assignedAdvisor.gucEmail}`}>{profile.assignedAdvisor.gucEmail}</a>
                  </div>
                ) : (
                  <p className="text-callout text-secondary">No advisor assigned yet.</p>
                )}
              </Panel>
            ) : (
              <Panel title="Group">
                <p className="text-callout text-secondary">Your group and timetable are under My schedule.</p>
              </Panel>
            )}
          </div>
        )}

        {profile && (
          <Panel title={student ? 'At a glance' : 'Your work'}>
            {!figures ? (
              <Skeleton width="70%" height="2.5rem" />
            ) : (
              <div className="figures">
                {student && (
                  <>
                    <Figure value={figures.courses?.courses.length} label="Courses this term" to="/schedule/courses" />
                    <Figure value={figures.courses?.totalCreditHours} label="Credit hours" to="/schedule" />
                    {advising && <Figure value={gpaText(figures.history?.student.gpa)} label="Cumulative GPA" to="/academic-history" />}
                    {advising && <Figure value={figures.history?.student.completedHours} label="Completed hours" to="/transcript" />}
                    {advising && figures.wallet && <Figure value={formatMoney(figures.wallet.balance, figures.wallet.currency)} label="Wallet balance" to="/wallet" />}
                  </>
                )}
                {profile.role === 'advisor' && (
                  <>
                    <Figure value={figures.students?.length} label="Your advising students" to={`/advising?advisor=${user.id}`} />
                    <Figure value={figures.slotChanges?.length} label="Slot changes waiting" to="/slot-change-requests?status=Pending" />
                    <Figure value={figures.extraHours?.filter((r) => r.decision === 'Pending').length} label="Extra hours pending" to="/advising" />
                  </>
                )}
                {profile.role === 'coordinator' && (
                  <>
                    <Figure value={figures.slotChanges?.length} label="Slot changes waiting" to="/slot-change-requests?status=Pending" />
                    <Figure value={figures.removals?.length} label="Removals to decide" to="/mandatory-removals?status=Pending" />
                    <Figure value={figures.extraHours} label="Extra hours to decide" to="/extra-hours?decision=Pending" />
                    <Figure value={figures.advisors?.length} label="Advisors" to="/advisors" />
                  </>
                )}
                {profile.role === 'administrator' && (
                  <>
                    <Figure value={figures.accounts} label="Accounts" to="/admin/accounts" />
                    <Figure value={figures.students} label="Students" to="/students" />
                    <Figure value={figures.courses} label="Courses in catalog" to="/admin/courses" />
                    <Figure value={figures.terms} label="Academic terms" to="/admin/terms" />
                  </>
                )}
              </div>
            )}
          </Panel>
        )}
      </div>
    </>
  );
}
