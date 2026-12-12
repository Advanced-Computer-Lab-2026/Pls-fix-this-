// The exams of every course on the same calendar as the students' (Exam schedule, Student clashes,
// Back-to-back requests). A day's exams of one time share a block; pressing a chip chooses it.
import { useState } from 'react';
import { CalendarFrame } from './CalendarFrame.jsx';
import { across, box } from './calendarStyle.js';
import { calendarHours, clockTime, layoutSchedule, monthsLabel, rangeLabel, scheduleWeeks, weekStart } from './examCalendar.js';
import { formatDay } from './examFormat.js';

const todayInCairo = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());

// The margin of a chip inside its block, whether it has the block's whole width or a part of it
function chipAcross({ left, width, first, last }) {
  const [before, after] = [first ? 8 : 2, last ? 7 : 2];
  return { left: `calc(${(left / 7) * 100}% + ${before}px)`, width: `calc(${(width / 7) * 100}% - ${before + after}px)` };
}

//   items: [{ id, date, start, end (minutes), label, tone, count?, about }] at least one;
//     about: what the chip says to a screen reader and on hover
//   tags: Map day -> { text, tone } written under the day; noun: what a chip is ('exam', 'clash', ...)
//   picked: the id of the chosen chip, or null; onPick(id or null)
export function StaffExamCalendar({ items, tags, noun = 'exam', plural = `${noun}s`, hint, perRow = 2, picked, onPick, view, onView }) {
  const [openWeek, setOpenWeek] = useState(null);
  const today = todayInCairo();
  const weeks = scheduleWeeks(items);
  const days = items.map((i) => i.date).sort();
  const focusDay = items.find((i) => i.id === picked)?.date ?? days.find((d) => d >= today) ?? days[0];
  const known = items.some((i) => weekStart(i.date) === openWeek) ? openWeek : null;
  const shownWeek = view === 'week' ? known ?? weekStart(focusDay) : known;
  const layout = layoutSchedule({ weeks, items, view, openWeek: shownWeek, hours: calendarHours(items), tags, perRow });
  const open = layout.rows.find((r) => r.open);
  // One order in the page whatever the day, so an exam that moves is seen moving
  const byId = (a, b) => a.id.localeCompare(b.id);

  function changeView(next) {
    if (next === 'month') setOpenWeek(null);
    onView(next);
  }

  return (
    <CalendarFrame
      layout={layout}
      title={view === 'week' && open ? `${rangeLabel(open.start, open.end)} ${open.end.slice(0, 4)}` : monthsLabel(days[0], days.at(-1))}
      hint={hint}
      today={today}
      view={view}
      focusDay={focusDay}
      weekNote={(row) => ({ text: `${row.count} ${row.count === 1 ? noun : plural}`, tone: 'plain' })}
      onView={changeView}
      onWeek={setOpenWeek}
      wide
    >
      {[...layout.slots].sort(byId).map((s) => (
        <div key={s.id} className={`exam-slot clash-motion${s.shown ? '' : ' is-hidden'}`} style={{ ...box(s.top, s.height), ...across(s.left, s.width) }}>
          {clockTime(s.start)} – {clockTime(s.end)}
        </div>
      ))}
      {[...layout.chips].sort(byId).map(({ id, item, ...chip }) => (
        <button
          key={id}
          type="button"
          className={`exam-chip clash-motion is-${item.tone}${chip.shown ? '' : ' is-hidden'}`}
          style={{ ...box(chip.top, chip.height), ...chipAcross(chip) }}
          aria-pressed={id === picked}
          aria-label={`${item.about}, ${formatDay(item.date, true)}, ${clockTime(item.start)} to ${clockTime(item.end)}`}
          title={item.about}
          onClick={() => onPick(id === picked ? null : id)}
        >
          <span>{item.label}</span>
          {item.count > 0 && <span className="exam-chip-count">{item.count}</span>}
        </button>
      ))}
    </CalendarFrame>
  );
}
