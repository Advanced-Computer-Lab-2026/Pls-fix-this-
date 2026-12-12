// The semester at a glance, in the assistant's answer (get_semester_load): one stacked bar per week
// of the term, official points (weekly classes, published exams) at the bottom and personal points
// (the student's own Google Calendar quizzes, deadlines, projects) on top, with dashed lines at the
// Moderate / High / Peak levels. The busiest week says "Peak" and this week's column is shaded.
// Clicking a bar opens that week's list: each item with its day and its start and end time, so the
// student knows when a quiz starts. The server counts every item once (planner.rules.js).
import { useState } from 'react';
import { Icon } from '../ui';
import { useChatActions } from './ChatActionsContext.js';

const PLOT_HEIGHT = 170; // px of bars above the week numbers
const LEVEL_NAMES = { light: 'Light', moderate: 'Moderate', high: 'High', peak: 'Peak' };
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const dayOf = (ymd) => DAY_NAMES[new Date(`${ymd}T00:00:00Z`).getUTCDay()];

// "Tue 10:00–10:45", "Thu" (all day), "Sat–Thu" (the week's classes)
function whenOf(item) {
  const day = dayOf(item.date);
  if (!item.startTime) return day;
  return item.endTime ? `${day} ${item.startTime}–${item.endTime}` : `${day} ${item.startTime}`;
}

// The week's list: its classes as one line, then its exams, quizzes and deadlines in time order
function itemsOf(week) {
  const classes = week.classes
    ? [{ key: 'classes', title: `${week.classes} ${week.classes === 1 ? 'class' : 'classes'}`, when: 'Sat–Thu', source: 'official' }]
    : [];
  return [
    ...week.items.map((item, index) => ({ key: `${item.date}-${index}`, title: item.title, when: whenOf(item), source: item.source })),
    ...classes,
  ];
}

function summaryOf(week) {
  const extra = week.items.length;
  if (!extra) return week.classes ? 'Only your classes this week. A good week to get ahead.' : 'Nothing on this week.';
  return `${extra} ${extra === 1 ? 'thing lands' : 'things land'} in this week, besides your classes:`;
}

function Bar({ week, scale, selected, peak, current, onPick }) {
  const label = `Week ${week.week}: ${LEVEL_NAMES[week.level]} · ${week.official} official + ${week.personal} personal points`;
  return (
    <div className={`chat-sl-col${current ? ' is-now' : ''}`}>
      {peak && <span className="chat-sl-peak">Peak</span>}
      <button
        type="button"
        className={`chat-sl-bar${selected ? ' is-on' : ''}`}
        onClick={onPick}
        aria-label={label}
        aria-pressed={selected}
        title={label}
        data-testid="chat-sl-bar"
      >
        {week.personal > 0 && <span className="chat-sl-seg is-personal" style={{ height: `${Math.round(week.personal * scale)}px` }} />}
        {week.official > 0 && <span className="chat-sl-seg is-official" style={{ height: `${Math.round(week.official * scale)}px` }} />}
      </button>
      <span className="chat-sl-num">{week.week}</span>
    </div>
  );
}

export function SemesterLoadCard({ card }) {
  const { ask, busy } = useChatActions();
  const load = card.load ?? {};
  const weeks = load.weeks ?? [];
  const levels = load.levels ?? { moderate: 18, high: 28, peak: 38 };
  const [picked, setPicked] = useState(load.currentWeek ?? load.peakWeek ?? 1);
  if (!weeks.length) return null;

  const top = Math.max(levels.peak + 6, ...weeks.map((week) => week.total));
  const scale = PLOT_HEIGHT / top;
  const week = weeks.find((w) => w.week === picked) ?? weeks[0];
  const items = itemsOf(week);
  const lines = [
    ['Moderate', levels.moderate],
    ['High', levels.high],
    ['Peak', levels.peak],
  ];

  return (
    <section className="chat-sl" aria-label="Semester by week" data-testid="chat-semester-load">
      <div className="chat-sl-head">
        <div>
          <p className="chat-sl-eyebrow">
            <Icon name="terms" size={14} />
            Semester planner
          </p>
          <h3 className="chat-sl-title">{load.term?.name ? `${load.term.name} · how busy each week is` : 'How busy each week is'}</h3>
        </div>
        {ask && (
          <button
            type="button"
            className="chat-lp-ai"
            aria-label={`Ask Vota about week ${week.week}`}
            title={`Ask Vota about week ${week.week}`}
            onClick={() => ask(`What should I focus on in week ${week.week}?`)}
            disabled={busy}
            data-testid="chat-sl-ask"
          >
            <Icon name="sparkle" size={16} />
          </button>
        )}
      </div>

      <div className="chat-sl-legend">
        <span><span className="chat-sl-key is-official" />Official</span>
        <span><span className="chat-sl-key is-personal" />Personal</span>
      </div>

      <div className="chat-sl-plot" style={{ '--chat-sl-plot': `${PLOT_HEIGHT}px` }}>
        {lines.map(([name, at]) => (
          <div key={name} className="chat-sl-line" style={{ bottom: `${18 + Math.round(at * scale)}px` }}>
            <span>{name}</span>
          </div>
        ))}
        <div className="chat-sl-bars">
          {weeks.map((w) => (
            <Bar
              key={w.week}
              week={w}
              scale={scale}
              selected={w.week === week.week}
              peak={w.week === load.peakWeek}
              current={w.week === load.currentWeek}
              onPick={() => setPicked(w.week)}
            />
          ))}
        </div>
      </div>
      <p className="chat-sl-note">
        Weeks 1–{weeks.length}
        {load.currentWeek ? ` · the shaded column is this week (${load.currentWeek})` : ''}
      </p>

      <div className="chat-sl-week" data-testid="chat-sl-week">
        <div className="chat-sl-week-head">
          <strong>Week {week.week}</strong>
          <span className={`chat-sl-level is-${week.level}`}>{LEVEL_NAMES[week.level]}</span>
        </div>
        <p className="chat-sl-why">{summaryOf(week)}</p>
        {items.length > 0 && (
          <ul className="chat-sl-items">
            {items.map((item) => (
              <li key={item.key} data-testid="chat-sl-item">
                <span className="chat-sl-item-text">
                  {item.title} <span className="chat-sl-when">· {item.when}</span>
                </span>
                <span className={`chat-sl-tag is-${item.source}`}>{item.source === 'personal' ? 'Personal' : 'Official'}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="chat-sl-foot">From your timetable, exam schedule and Google Calendar. Classes are counted once.</p>
    </section>
  );
}
