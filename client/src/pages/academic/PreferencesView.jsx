// Req 58: a student's scheduling preferences, read-only, section by section in priority order.
// Shared by the staff's student details and the draft builder.
import { Notice } from '../../components/ui';

export const SECTION_TITLES = {
  preferredDays: 'Preferred days',
  avoidedDays: 'Days to avoid',
  daysOff: 'Days off wanted',
  preferredTimes: 'Preferred times',
  avoidedTimes: 'Times to avoid',
  preferredGroups: 'Preferred groups',
};

export function PreferencesView({ preferences, message, disclaimer }) {
  if (!preferences) return <Notice>{message ?? 'No preferences submitted for this term.'}</Notice>;
  const filled = Object.keys(SECTION_TITLES).filter((key) => preferences[key]?.length);

  return (
    <div className="stack-sm">
      {filled.length === 0 && !preferences.note && <p className="text-callout text-secondary">The student submitted empty preferences.</p>}
      <dl className="details" style={{ '--details-columns': 2 }}>
        {filled.map((key) => (
          <div key={key} className="details-item">
            <dt>{SECTION_TITLES[key]}</dt>
            <dd>
              <ol className="pref-list">
                {preferences[key].map((item) => (
                  <li key={item.label}>
                    <span className="pref-rank tabular">{item.priority}.</span> {item.label.replace(/^[^:]+:\s*/, '')}
                  </li>
                ))}
              </ol>
            </dd>
          </div>
        ))}
        {preferences.note && (
          <div className="details-item is-wide">
            <dt>Note</dt>
            <dd>{preferences.note}</dd>
          </div>
        )}
      </dl>
      {disclaimer && <p className="text-footnote text-secondary">{disclaimer}</p>}
    </div>
  );
}
