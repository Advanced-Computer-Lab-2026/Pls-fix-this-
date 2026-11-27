// Req 58: a student's scheduling preferences, read-only, for Advisors and Coordinators: the same
// week grid the student fills in (days x periods; Prefer green, Avoid red; a day's mark on its name
// and dashed on its unmarked periods), then a summary as chips: the ranked day lists (preferred days,
// avoided days, desired days off), the time ranges grouped by their periods, the groups and the note.
// Time ranges and groups are not ranked.
// Shared by the staff's student workspace and the draft builder (compact: smaller cells).
import { PERIODS } from '../../components/schedule/WeeklySchedule.jsx';
import { Icon, Notice } from '../../components/ui';
import './preferences.css';

const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const SLOTS = [1, 2, 3, 4, 5];
const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th'];

// Kept for other screens that name the sections
export const SECTION_TITLES = {
  preferredDays: 'Preferred days',
  avoidedDays: 'Avoided days',
  daysOff: 'Desired days off',
  preferredTimes: 'Preferred time ranges',
  avoidedTimes: 'Avoided time ranges',
  preferredGroups: 'Preferred groups',
};

const CELL = { prefer: 'Prefer', avoid: 'Avoid' };

// Every period a time item covers ("Sunday|2"); an item without a day covers every day
function periodsOf(items = []) {
  const periods = new Set();
  for (const item of items) {
    for (const day of item.day ? [item.day] : DAYS) {
      for (const slot of SLOTS) if (slot >= item.fromSlot && slot <= item.toSlot) periods.add(`${day}|${slot}`);
    }
  }
  return periods;
}

const dayRanks = (items = []) => new Map(items.map((i) => [i.day, i.priority]));

// Time ranges grouped by their periods, so the same range on several days reads once:
// [{ key, periods: '1st–2nd', time: '08:15–11:30', days: ['Saturday', 'Tuesday'] }], earliest first
function groupRanges(items = []) {
  const groups = new Map();
  for (const { day, fromSlot, toSlot } of items) {
    const key = `${fromSlot}-${toSlot}`;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        fromSlot,
        toSlot,
        periods: fromSlot === toSlot ? `${ORDINALS[fromSlot - 1]} period` : `${ORDINALS[fromSlot - 1]}–${ORDINALS[toSlot - 1]}`,
        time: `${PERIODS.find((p) => p.number === fromSlot)?.startTime}–${PERIODS.find((p) => p.number === toSlot)?.endTime}`,
        days: new Set(),
      });
    }
    for (const d of day ? [day] : DAYS) groups.get(key).days.add(d);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, days: DAYS.filter((d) => g.days.has(d)) }))
    .sort((a, b) => a.fromSlot - b.fromSlot || a.toSlot - b.toSlot);
}

export function PreferencesView({ preferences, message, disclaimer, compact = false }) {
  if (!preferences) return <Notice>{message ?? 'No preferences submitted for this term.'}</Notice>;

  const prefer = periodsOf(preferences.preferredTimes);
  const avoid = periodsOf(preferences.avoidedTimes);
  const preferredDays = dayRanks(preferences.preferredDays);
  const avoidedDays = dayRanks(preferences.avoidedDays);
  const daysOff = dayRanks(preferences.daysOff);
  const groups = preferences.preferredGroups ?? [];
  const marked = prefer.size + avoid.size + preferredDays.size + avoidedDays.size;

  // A day's mark in the grid and its rank: avoided, then preferred (days off are listed apart)
  const dayMark = (day) => {
    if (avoidedDays.has(day)) return { kind: 'avoid', label: 'Avoided', rank: avoidedDays.get(day) };
    if (preferredDays.has(day)) return { kind: 'prefer', label: 'Preferred', rank: preferredDays.get(day) };
    return null;
  };

  // The three ranked day lists, most important first
  const ranked = [
    ['preferredDays', 'prefer'],
    ['avoidedDays', 'avoid'],
    ['daysOff', 'off'],
  ]
    .map(([key, tone]) => ({ key, tone, items: [...(preferences[key] ?? [])].sort((a, b) => a.priority - b.priority) }))
    .filter((section) => section.items.length > 0);
  // Time ranges, unranked, grouped by their periods
  const timeRanges = [
    ['preferredTimes', 'prefer'],
    ['avoidedTimes', 'avoid'],
  ]
    .map(([key, tone]) => ({ key, tone, groups: groupRanges(preferences[key]) }))
    .filter((section) => section.groups.length > 0);
  const hasSummary = ranked.length > 0 || timeRanges.length > 0 || groups.length > 0 || Boolean(preferences.note);

  return (
    <div className={`stack-sm pref-view${compact ? ' is-compact' : ''}`}>
      {marked === 0 && daysOff.size === 0 && groups.length === 0 && !preferences.note && (
        <p className="text-callout text-secondary">The student submitted empty preferences.</p>
      )}

      {marked > 0 && (
        <>
          <div className="pref-grid-wrap pref-view-grid">
            <table className="pref-grid">
              <thead>
                <tr>
                  <th scope="col" className="pref-corner">
                    Period
                  </th>
                  {DAYS.map((day) => {
                    const mark = dayMark(day);
                    return (
                      <th key={day} scope="col">
                        <span className={`pref-day is-static${mark ? ` is-${mark.kind}` : ''}${daysOff.has(day) ? ' is-dayoff' : ''}`}>
                          {day.slice(0, 3)}
                          {mark ? (
                            <span className={`pref-day-state is-${mark.kind}`}>
                              {mark.label} · #{mark.rank}
                            </span>
                          ) : (
                            daysOff.has(day) && <span className="pref-day-state is-off">Day off · #{daysOff.get(day)}</span>
                          )}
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
                      // A period's own mark wins over its day's mark
                      const own = avoid.has(key) ? 'avoid' : prefer.has(key) ? 'prefer' : '';
                      const kind = own || dayMark(day)?.kind || '';
                      return (
                        <td key={day}>
                          <span
                            className={`pref-cell is-static${kind ? ` is-${kind}` : ''}${kind && !own ? ' is-whole-day' : ''}${daysOff.has(day) ? ' is-dayoff' : ''}`}
                            aria-label={`${day} ${ORDINALS[slot - 1]} period: ${kind ? CELL[kind].toLowerCase() : 'no preference'}`}
                          >
                            {kind && CELL[kind]}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="pref-legend text-footnote text-secondary">
            <span>
              <span className="pref-swatch is-prefer" aria-hidden="true" /> Prefer
            </span>
            <span>
              <span className="pref-swatch is-avoid" aria-hidden="true" /> Avoid
            </span>
            <span>Dashed = from the day’s mark</span>
          </p>
        </>
      )}

      {/* The summary, as chips */}
      {hasSummary && (
        <div className="pref-summary">
          {ranked.length > 0 && (
            <div className="pref-summary-row">
              {ranked.map((section) => (
                <div key={section.key} className="pref-summary-block">
                  <p className="pref-summary-label">
                    <span className={`pref-swatch is-${section.tone}`} aria-hidden="true" />
                    {SECTION_TITLES[section.key]}
                  </p>
                  <ol className="pref-chips" aria-label={`${SECTION_TITLES[section.key]}, most important first`}>
                    {section.items.map((item) => (
                      <li key={item.day} className={`pref-chip is-${section.tone}`}>
                        <span className="pref-chip-rank">{item.priority}</span>
                        {item.day}
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>
          )}

          {timeRanges.length > 0 && (
            <div className="pref-summary-row">
              {timeRanges.map((section) => (
                <div key={section.key} className="pref-summary-block">
                  <p className="pref-summary-label">
                    <span className={`pref-swatch is-${section.tone}`} aria-hidden="true" />
                    {SECTION_TITLES[section.key]}
                  </p>
                  <ul className="pref-ranges">
                    {section.groups.map((g) => (
                      <li key={g.key}>
                        <span className="pref-range-time">
                          <strong>{g.periods}</strong>
                          <span>{g.time}</span>
                        </span>
                        <span className="pref-chips">
                          {g.days.length === DAYS.length ? (
                            <span className={`pref-chip is-${section.tone}`}>Every day</span>
                          ) : (
                            g.days.map((d) => (
                              <span key={d} className={`pref-chip is-${section.tone}`} title={d}>
                                {d.slice(0, 3)}
                              </span>
                            ))
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {(groups.length > 0 || preferences.note) && (
            <div className="pref-summary-row">
              {groups.length > 0 && (
                <div className="pref-summary-block">
                  <p className="pref-summary-label">{SECTION_TITLES.preferredGroups}</p>
                  <ul className="pref-chips">
                    {groups.map((g) => (
                      <li key={g.group} className="pref-chip">
                        Group {g.group}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {preferences.note && (
                <div className="pref-summary-block">
                  <p className="pref-summary-label">Note</p>
                  <blockquote className="pref-note-quote">{preferences.note}</blockquote>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {disclaimer && (
        <p className="pref-disclaimer">
          <Icon name="info" size={16} />
          <span>{disclaimer}</span>
        </p>
      )}
    </div>
  );
}
