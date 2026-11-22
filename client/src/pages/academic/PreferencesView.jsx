// Req 58: a student's scheduling preferences, read-only, for Advisors and Coordinators: the same
// week grid the student fills in (days x periods, Prefer in the accent, Avoid in green, whole days
// marked on the day's name), each mark with its rank, then the groups and the note.
// Shared by the staff's student workspace and the draft builder (compact: smaller cells).
import { PERIODS } from '../../components/schedule/WeeklySchedule.jsx';
import { Notice } from '../../components/ui';
import './preferences.css';

const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const SLOTS = [1, 2, 3, 4, 5];
const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th'];

// Kept for other screens that name the sections
export const SECTION_TITLES = {
  preferredDays: 'Preferred days',
  avoidedDays: 'Days to avoid',
  daysOff: 'Days off wanted',
  preferredTimes: 'Preferred times',
  avoidedTimes: 'Times to avoid',
  preferredGroups: 'Preferred groups',
};

// Every period a time item covers ("Sunday|2" -> rank); an item without a day covers every day
function periodRanks(items = []) {
  const ranks = new Map();
  for (const item of items) {
    for (const day of item.day ? [item.day] : DAYS) {
      for (const slot of SLOTS) {
        if (slot >= item.fromSlot && slot <= item.toSlot && !ranks.has(`${day}|${slot}`)) ranks.set(`${day}|${slot}`, item.priority);
      }
    }
  }
  return ranks;
}

const dayRanks = (items = []) => new Map(items.map((i) => [i.day, i.priority]));

export function PreferencesView({ preferences, message, disclaimer, compact = false }) {
  if (!preferences) return <Notice>{message ?? 'No preferences submitted for this term.'}</Notice>;

  const prefer = periodRanks(preferences.preferredTimes);
  const avoid = periodRanks(preferences.avoidedTimes);
  const preferredDays = dayRanks(preferences.preferredDays);
  const avoidedDays = dayRanks([...(preferences.daysOff ?? []), ...(preferences.avoidedDays ?? [])]);
  const groups = preferences.preferredGroups ?? [];
  const marked = prefer.size + avoid.size + preferredDays.size + avoidedDays.size;

  return (
    <div className={`stack-sm pref-view${compact ? ' is-compact' : ''}`}>
      {marked === 0 && groups.length === 0 && !preferences.note && (
        <p className="text-callout text-secondary">The student submitted empty preferences.</p>
      )}

      {marked > 0 && (
        <div className="pref-grid-wrap pref-view-grid">
          <table className="pref-grid">
            <thead>
              <tr>
                <th scope="col" className="pref-corner">
                  Period
                </th>
                {DAYS.map((day) => {
                  const off = avoidedDays.get(day);
                  const liked = preferredDays.get(day);
                  return (
                    <th key={day} scope="col">
                      <span className="pref-day is-static">
                        {day.slice(0, 3)}
                        {off != null && <span className="pref-day-state is-free">Avoided · #{off}</span>}
                        {off == null && liked != null && <span className="pref-day-state is-prefer">Preferred · #{liked}</span>}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {SLOTS.map((slot) => (
                <tr key={slot}>
                  <th scope="row" className="pref-period">
                    <strong>{ORDINALS[slot - 1]}</strong>
                    <span>{PERIODS.find((p) => p.number === slot)?.startTime}</span>
                  </th>
                  {DAYS.map((day) => {
                    const key = `${day}|${slot}`;
                    const wholeDay = avoidedDays.has(day);
                    const kind = wholeDay || avoid.has(key) ? 'free' : prefer.has(key) ? 'prefer' : '';
                    const rank = kind === 'prefer' ? prefer.get(key) : avoid.get(key);
                    return (
                      <td key={day}>
                        <span
                          className={`pref-cell is-static${kind ? ` is-${kind}` : ''}${wholeDay ? ' is-off' : ''}`}
                          aria-label={`${day} ${ORDINALS[slot - 1]} period: ${kind === 'prefer' ? 'preferred' : kind ? 'avoided' : 'no preference'}`}
                        >
                          {kind && !wholeDay ? `${kind === 'prefer' ? 'Prefer' : 'Avoid'} #${rank}` : kind ? 'Avoid' : ''}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(groups.length > 0 || preferences.note) && (
        <dl className="details" style={{ '--details-columns': 2 }}>
          {groups.length > 0 && (
            <div className="details-item">
              <dt>Preferred groups</dt>
              <dd>{groups.map((g) => `#${g.priority} Group ${g.group}`).join(' · ')}</dd>
            </div>
          )}
          {preferences.note && (
            <div className="details-item">
              <dt>Note</dt>
              <dd>{preferences.note}</dd>
            </div>
          )}
        </dl>
      )}

      {marked > 0 && (
        <p className="pref-legend text-footnote text-secondary">
          <span>
            <span className="pref-swatch is-prefer" aria-hidden="true" /> Prefer
          </span>
          <span>
            <span className="pref-swatch is-free" aria-hidden="true" /> Avoid
          </span>
          <span>#1 = most important</span>
        </p>
      )}
      {disclaimer && <p className="text-footnote text-secondary">{disclaimer}</p>}
    </div>
  );
}
