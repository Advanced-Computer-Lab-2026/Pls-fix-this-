// Req 4: the logged-in user's own profile. There is no id in the URL, so no one can open another
// user's profile from here.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { ROLE_LABELS } from '../../session/menu.js';
import { Spinner, StatusBadge } from '../../components/ui';
import { initialsOf } from '../../components/layout/AppShell.jsx';
import './profile.css';
import { standingLabel, studentTypeLabel } from '../students/studentFormat.js';

function fieldsOf(profile) {
  const fields = [
    { key: 'fullName', label: 'Full name', value: profile.fullName },
    { key: 'gucEmail', label: 'GUC email', value: profile.gucEmail },
    { key: 'role', label: 'Role', value: ROLE_LABELS[profile.role] ?? profile.role },
  ];
  if (profile.role !== 'student') return fields;

  fields.push(
    { key: 'studentId', label: 'Student ID', value: profile.studentId },
    { key: 'studentType', label: 'Student type', value: studentTypeLabel(profile.studentType) },
    { key: 'major', label: 'Major', value: profile.major },
    { key: 'currentSemester', label: 'Current semester', value: profile.currentSemester },
    { key: 'academicStanding', label: 'Academic standing', value: standingLabel(profile.academicStanding) },
    { key: 'scheduleStatus', label: 'Schedule status', value: <StatusBadge status={profile.scheduleStatus} /> }
  );
  // Only advising students have an advisor
  if (profile.studentType === 'advising') {
    const advisor = profile.assignedAdvisor;
    fields.push({
      key: 'assignedAdvisor',
      label: 'Assigned advisor',
      value: advisor ? (
        <>
          {advisor.fullName}
          <br />
          <a href={`mailto:${advisor.gucEmail}`}>{advisor.gucEmail}</a>
        </>
      ) : (
        <span className="muted">No advisor assigned yet</span>
      ),
    });
  }
  return fields;
}

export function ProfilePage() {
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .get('/users/me/profile')
      .then((data) => !cancelled && setProfile(data.profile))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="page" data-testid="profile-page">
      <header className="page-header">
        <div>
          <h1>Profile</h1>
          <p>Your account details. Contact the university to change them.</p>
        </div>
      </header>

      {error && (
        <p role="alert" className="notice notice-danger" data-testid="profile-error">
          {error}
        </p>
      )}

      {!profile && !error && <Spinner label="Loading your profile" />}

      {profile && (
        <section className="panel profile-card">
          {/* Who this is, at a glance: like the name on a university ID card */}
          <div className="profile-identity" data-testid="profile-identity">
            <span className="profile-avatar" aria-hidden="true">
              {initialsOf(profile.fullName)}
            </span>
            <div>
              <p className="profile-name">{profile.fullName}</p>
              <p className="profile-meta">
                {ROLE_LABELS[profile.role] ?? profile.role}
                {profile.studentId ? ` · ${profile.studentId}` : ''} · {profile.gucEmail}
              </p>
            </div>
          </div>
          <dl className="facts">
            {fieldsOf(profile).map((field) => (
              <div key={field.key} className="fact" data-testid={`profile-field-${field.key}`}>
                <dt>{field.label}</dt>
                <dd>{field.value ?? '—'}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  );
}
