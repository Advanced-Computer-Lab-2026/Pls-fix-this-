// A student's exams on the calendar (Exam clashes, My exams, and a clash's details): a month whose
// weeks open into hours where they are, and a Weekly view that folds the other weeks away. Every exam
// is one bar that keeps its place in the page while its position changes, so opening a week,
// switching the view or moving an exam is seen as a movement. All the positions come from
// examCalendar.js; the weeks, days and buttons are CalendarFrame's.
import { useState } from 'react';
import { CalendarFrame } from './CalendarFrame.jsx';
import { across, box, px } from './calendarStyle.js';
import {
  calendarExams, calendarHours, calendarWeeks, clashMarks, clockTime, layoutCalendar, monthsLabel, rangeLabel, timetableWeeks, toTime, weekStart,
} from './examCalendar.js';
import { KINDS, KIND_LABEL, formatDay, time12 } from './examFormat.js';

const KIND_NAME = Object.fromEntries(KINDS.map((k) => [k.id, k.label]));
// "11" on the hour, "11:30" otherwise: the clash mark is narrow on a phone
const shortTime = (minutes) => clockTime(minutes).replace(':00', '');

// What is written under a day's number, and its colour
function dayTags(exams, marks, choosing) {
  const tags = new Map();
  for (const e of exams) if (e.tag) tags.set(e.date, { text: e.tag, tone: e.tone === 'waiting' ? 'waiting' : 'moved' });
  for (const m of marks) if (m.on) tags.set(m.date, { text: 'Clash', tone: 'clash' });
  for (const c of choosing) if (!tags.has(c.deadline)) tags.set(c.deadline, { text: 'Last day to choose', tone: 'deadline' });
  return tags;
}

//   rows: the exam timetable; cases: the student's clash cases of the term
//   On the Exam clashes page: kind: 'midterm' | 'final'; selected: the case being solved;
//   plans: its ways; tried: the way being tried (or null). Without them: every exam of the term.
export function ClashCalendar({ kind = null, rows, cases, selected = null, plans = [], tried = null, today, view, onView }) {
  const [openWeek, setOpenWeek] = useState(null);

  const trying = tried && { caseId: selected.id, plan: tried };
  const exams = calendarExams({ rows, cases, trying });
  const weeks = kind ? calendarWeeks({ kind, rows, cases, plans }) : timetableWeeks(exams);
  const marks = clashMarks({ cases, trying });
  const inWeeks = exams.filter((e) => weeks.some((w) => w.start === weekStart(e.date)));
  const hours = calendarHours(inWeeks, cases.filter((c) => !kind || c.kind === kind), plans);
  const choosing = selected ? [selected].filter((c) => c.canChoose && !tried) : cases.filter((c) => c.canChoose);
  // What to look at first: where the exam goes, the clash, or the next exam
  const focusDay = selected
    ? (tried ?? selected.choice)?.moved?.[0]?.date ?? selected.exams[0].date
    : (marks.find((m) => m.on) ?? inWeeks.find((e) => e.date >= today) ?? inWeeks.at(-1)).date;
  // The Weekly view always has a week: the one that was open, or the clash's
  const known = weeks.some((w) => w.start === openWeek) ? openWeek : null;
  const shownWeek = view === 'week' ? known ?? weekStart(selected?.exams[0].date ?? focusDay) : known;
  const tags = dayTags(exams, marks, choosing);
  const layout = layoutCalendar({ weeks, exams, marks, view, openWeek: shownWeek, hours, tags });
  const open = layout.rows.find((r) => r.open);
  // Bars keep one order in the page, whatever day they are on, so a move is animated
  const bars = [...layout.bars].sort((a, b) => a.id.localeCompare(b.id));
  const mainDays = inWeeks.filter((e) => weeks.some((w) => !w.target && w.start === weekStart(e.date))).map((e) => e.date);
  const title = view === 'week' && open
    ? `${rangeLabel(open.start, open.end)} ${open.end.slice(0, 4)}`
    : monthsLabel(mainDays[0] ?? focusDay, mainDays.at(-1) ?? focusDay);

  function changeView(next) {
    if (next === 'month') setOpenWeek(null);
    onView(next);
  }

  function weekNote(row) {
    if (row.days.some((d) => d.mark)) return { text: 'Clash', tone: 'clash' };
    if (row.target && row.days.some((d) => d.tag?.tone === 'moved')) return { text: 'Exam moved here', tone: 'moved' };
    if (row.days.some((d) => d.tag?.tone === 'waiting')) return { text: 'Waiting for approval', tone: 'waiting' };
    if (row.target) return { text: kind === 'final' ? 'Make-up week' : 'Finals', tone: 'plain' };
    return { text: KIND_NAME[kind ?? row.kind], tone: 'plain' };
  }

  return (
    <CalendarFrame
      layout={layout}
      title={title}
      hint={view === 'week' ? 'The exams by the hour.' : 'Press a week to see its hours.'}
      today={today}
      view={view}
      focusDay={focusDay}
      weekNote={weekNote}
      onView={changeView}
      onWeek={setOpenWeek}
    >
      {bars.map((b) => (
        <div
          key={b.id}
          className={`clash-bar clash-motion is-${b.exam.tone}${b.shown ? '' : ' is-hidden'}`}
          style={{ ...box(b.top, b.height), ...across(b.left, b.width), paddingTop: px(b.pad) }}
        >
          {/* A midterm can move to the day of a final, so the other kind says what it is */}
          <strong>{b.exam.courseCode}{b.exam.kind !== (kind ?? (b.week.kind === 'midterm' ? 'midterm' : 'final')) && b.width === 1 && ` ${KIND_LABEL[b.exam.kind].toLowerCase()}`}</strong>
          <span aria-hidden="true">{b.exam.start === null ? 'With its final' : `${clockTime(b.exam.start)} – ${clockTime(b.exam.end)}`}</span>
          {b.width === 1 && b.height > 80 && <span className="clash-bar-name" aria-hidden="true">{b.exam.courseName}</span>}
          <span className="visually-hidden">
            {`${b.exam.courseName}, ${formatDay(b.exam.date, true)}${b.exam.start === null ? '' : `, ${time12(toTime(b.exam.start))} to ${time12(toTime(b.exam.end))}`}`}
          </span>
        </div>
      ))}
      {layout.bands.map((b) => (
        <div key={b.caseId} className={`clash-band clash-motion${b.shown ? '' : ' is-hidden'}`} style={{ ...box(b.top, b.height), ...across(b.left, b.width) }}>
          {`${b.examIds.length === 2 ? 'Both' : 'Clash'} at ${shortTime(b.start)} – ${shortTime(b.end)}`}
        </div>
      ))}
    </CalendarFrame>
  );
}
