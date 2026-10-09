// Saved scheduling preferences, read-only: every section in priority order with the server's
// wording, the note and the last update. Used by the student once the deadline has passed and by
// the advisor's and coordinator's Preferences tab (req 58).
import { formatDateTime } from '../../lib/format.js';
import { SECTIONS } from './preferencesFormat.js';
import './preferences.css';

export function PreferencesView({ preferences, testId = 'preferences-view' }) {
  return (
    <div className="stack" data-testid={testId}>
      <div className="prefs-view-grid">
        {SECTIONS.map((section) => {
          const items = preferences[section.key] ?? [];
          return (
            <section key={section.key} className="prefs-view-section" data-testid={`${testId}-${section.key}`}>
              <h3>{section.title}</h3>
              {items.length ? (
                <ol className="prefs-view-list">
                  {items.map((item) => (
                    <li key={item.priority}>{item.label}</li>
                  ))}
                </ol>
              ) : (
                <p className="muted">None</p>
              )}
            </section>
          );
        })}
      </div>

      <section className="prefs-view-section">
        <h3>Note</h3>
        <p className={preferences.note ? 'prefs-note' : 'muted'} data-testid={`${testId}-note`}>
          {preferences.note || 'No note'}
        </p>
      </section>

      <p className="muted" data-testid={`${testId}-updated`}>
        Last updated {formatDateTime(preferences.updatedAt ?? preferences.submittedAt)}
      </p>
    </div>
  );
}
