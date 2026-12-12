// The frame of every exam calendar: the title with Monthly / Weekly, the week buttons of the Weekly
// view, and the weeks with their days and hours. What lies on the days (a student's exams, or every
// exam for staff) is given as children, drawn over the weeks.
import { useEffect, useRef } from 'react';
import { Icon, Tabs } from '../../components/ui';
import { box, px } from './calendarStyle.js';
import { WEEKDAYS, clockTime, dayIndex, rangeLabel } from './examCalendar.js';
import { formatDay } from './examFormat.js';
import './clashCalendar.css';

const VIEWS = [
  { id: 'month', label: 'Monthly' },
  { id: 'week', label: 'Weekly' },
];
const dayNumber = (date) => Number(date.slice(8));

//   layout: { rows, height } from examCalendar.js; focusDay: the day to bring into sight on a phone
//   weekNote(row) -> { text, tone } under a week's button; onWeek(start or null): a week is opened
export function CalendarFrame({ layout, title, hint, today, view, focusDay, weekNote, onView, onWeek, wide = false, children }) {
  const scroller = useRef(null);
  const open = layout.rows.find((r) => r.open);
  const lines = (open ?? layout.rows[0]).hours;

  // On a narrow screen the calendar scrolls sideways: bring the clash, or where its exam goes, into sight
  useEffect(() => {
    const el = scroller.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    const column = el.scrollWidth / 7.5;
    el.scrollTo?.({ left: column * (dayIndex(focusDay) + 1) - el.clientWidth / 2, behavior: 'smooth' });
  }, [focusDay]);

  return (
    <section className="panel clash-calendar" aria-label="Exam calendar">
      <header className="clash-calendar-head">
        <div>
          <h2 className="clash-calendar-title">{title}</h2>
          <p className="text-callout text-secondary">{hint}</p>
        </div>
        <Tabs tabs={VIEWS} value={view} onChange={onView} variant="segmented" label="Calendar view" />
      </header>

      <div className={`clash-weeks${view === 'week' ? ' is-shown' : ''}`} inert={view !== 'week'}>
        <div className="clash-weeks-inner">
          <div className="clash-weeks-row" role="group" aria-label="Week">
            {layout.rows.filter((r) => r.canOpen).map((r) => {
              const note = weekNote(r);
              return (
                <button key={r.start} type="button" className="clash-week-tab" aria-pressed={r.open} onClick={() => onWeek(r.start)}>
                  <strong>{formatDay(r.start)} – {formatDay(r.end)}</strong>
                  <span className={`clash-text-${note.tone}`}>{note.text}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="clash-scroll" ref={scroller}>
        <div className={`clash-grid-width${wide ? ' is-wide' : ''}`}>
          <div className="clash-weekdays" aria-hidden="true">
            {WEEKDAYS.map((name) => <span key={name}>{name}</span>)}
          </div>
          <div className="clash-grid clash-motion" style={{ height: px(layout.height) }}>
            {layout.rows.filter((r) => r.heading).map((r) => (
              <h3 key={r.heading} className={`clash-grid-heading clash-motion${r.headingHeight ? '' : ' is-hidden'}`} style={box(r.headingTop, r.headingHeight)}>
                <span>{r.heading}</span>
              </h3>
            ))}

            {layout.rows.map((r) => {
              const canToggle = view === 'month' && r.canOpen;
              const toggle = () => onWeek(r.open ? null : r.start);
              return (
                <div
                  key={r.start}
                  className={`clash-row clash-motion${r.open ? ' is-open' : ''}${r.shown ? '' : ' is-hidden'}`}
                  style={box(r.top, r.height)}
                  inert={!r.shown}
                >
                  <div className="clash-gutter">
                    {canToggle && (
                      <button type="button" className="clash-toggle" aria-expanded={r.open} aria-label={`${rangeLabel(r.start, r.end)} by the hour`} onClick={toggle}>
                        <Icon name="chevron-right" size={18} />
                      </button>
                    )}
                    {r.hours.map((h) => (
                      <span key={h.minutes} className="clash-hour clash-motion" aria-hidden="true" style={{ top: px(h.top) }}>{clockTime(h.minutes)}</span>
                    ))}
                  </div>
                  {/* The button beside the week does the same for the keyboard */}
                  <div className={`clash-days${canToggle ? ' can-open' : ''}`} onClick={canToggle ? toggle : undefined}>
                    {r.days.map((d) => (
                      <div key={d.date} className={`clash-day${d.tag ? ` is-${d.tag.tone}` : ''}${r.canOpen ? '' : ' is-quiet'}`}>
                        <span className={`clash-day-number${d.date === today ? ' is-today' : ''}`}>
                          {dayNumber(d.date) === 1 ? formatDay(d.date) : dayNumber(d.date)}
                          {d.date === today && <span className="visually-hidden"> (today)</span>}
                        </span>
                        {d.tag && <span className={`clash-day-tag clash-motion clash-text-${d.tag.tone}`} style={{ top: px(d.tagTop) }}>{d.tag.text}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}

            <div className="clash-bars">
              {lines.map((h) => (
                <span key={h.minutes} className={`clash-line clash-motion${open ? ' is-shown' : ''}`} aria-hidden="true" style={{ top: px((open?.top ?? 0) + h.top) }} />
              ))}
              {children}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
