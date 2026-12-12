// The exam clash calendar, as plain calculations (no React): which exam is on which day once a way
// to sit a clash is tried or chosen, which weeks are shown, and where every bar is drawn. The month
// and the week view are one drawing: a week is either closed (its exams stacked) or open (its exams
// at their hours), so going from one to the other is only a change of position.

const DAY = 24 * 60 * 60 * 1000;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const WEEKDAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

const utc = (date) => new Date(`${date}T00:00:00Z`);
export const addDays = (date, n) => new Date(utc(date).getTime() + n * DAY).toISOString().slice(0, 10);
// 0 (Saturday) to 6 (Friday)
export const dayIndex = (date) => (utc(date).getUTCDay() + 1) % 7;
// The Saturday its week starts on
export const weekStart = (date) => addDays(date, -dayIndex(date));

export const toMinutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const toTime = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
// 660 -> "11:00", 780 -> "1:00"
export const clockTime = (m) => `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, '0')}`;

// "2 – 8 January", "30 January – 5 February"
export function rangeLabel(from, to) {
  const [a, b] = [utc(from), utc(to)];
  const [ma, mb] = [MONTHS[a.getUTCMonth()], MONTHS[b.getUTCMonth()]];
  return ma === mb ? `${a.getUTCDate()} – ${b.getUTCDate()} ${mb}` : `${a.getUTCDate()} ${ma} – ${b.getUTCDate()} ${mb}`;
}

// "January 2027", "December 2026 – January 2027"
export function monthsLabel(from, to) {
  const name = (date) => `${MONTHS[utc(date).getUTCMonth()]} ${date.slice(0, 4)}`;
  return name(from) === name(to) ? name(to) : `${name(from)} – ${name(to)}`;
}

// The clashing exams one after the other from the earliest start, the first one first
export function backToBackOrder(clash, firstCode, codes = clash.choice?.backToBack ?? clash.exams.map((e) => e.courseCode)) {
  const exams = codes.map((code) => clash.exams.find((e) => e.courseCode === code)).filter(Boolean);
  const first = exams.find((e) => e.courseCode === firstCode) ?? exams[0];
  const ordered = [first, ...exams.filter((e) => e !== first)];
  let at = Math.min(...exams.map((e) => toMinutes(e.startTime)));
  return ordered.map((e) => {
    const row = { ...e, start: toTime(at), end: toTime(at + e.durationMinutes) };
    at += e.durationMinutes;
    return row;
  });
}

// --- The exams and their days -----------------------------------------------------------------

const CLASH_TONES = ['first', 'second', 'third'];
// The exam weeks a moved exam is sat in: an alternate midterm is on the day of its final
const ARRANGED_RUN = { alternate_midterm: 'final', makeup: 'makeup' };

// Every exam of the student as it is drawn. rows: the exam timetable; cases: the clash cases;
// trying: { caseId, plan } a way being tried on the calendar (not sent yet).
// start and end are minutes, or null when the exam has no time of its own (an alternate midterm arranged before
// those had a time).
export function calendarExams({ rows = [], cases = [], trying = null }) {
  const exams = new Map(
    rows.map((r) => [String(r.id), {
      id: String(r.id), kind: r.kind, courseCode: r.courseCode, courseName: r.courseName, date: r.date,
      start: r.startTime ? toMinutes(r.startTime) : null, end: r.endTime ? toMinutes(r.endTime) : null, tone: 'plain', tag: null, run: ARRANGED_RUN[r.arrangement] ?? r.kind,
    }])
  );
  const rowOf = new Map(rows.map((r) => [String(r.id), r]));

  for (const c of cases) {
    if (c.status === 'Resolved') continue;
    const tried = c.status === 'Open' && trying?.caseId === c.id ? trying.plan : null;
    const plan = tried ?? c.choice;
    const order = plan?.backToBack ? backToBackOrder(c, c.decision?.firstCourseCode, plan.backToBack) : [];
    c.exams.forEach((e, i) => {
      const start = toMinutes(e.startTime);
      const exam = {
        id: String(e.id), kind: e.kind, courseCode: e.courseCode, courseName: e.courseName, date: e.date,
        start, end: start + e.durationMinutes, tone: CLASH_TONES[i % CLASH_TONES.length], tag: null, run: e.kind,
      };
      const moved = plan?.moved?.find((m) => m.courseCode === e.courseCode);
      const turn = order.find((o) => o.courseCode === e.courseCode);
      if (moved) {
        const row = rowOf.get(exam.id);
        const length = moved.durationMinutes ?? (row?.arrangement === 'makeup' ? row.durationMinutes : e.durationMinutes);
        const at = moved.startTime ? toMinutes(moved.startTime) : null;
        Object.assign(exam, { date: moved.date, start: at, end: at === null ? null : at + length, tone: 'moved', tag: 'Moved here', run: ARRANGED_RUN[moved.kind] });
      } else if (turn) {
        Object.assign(exam, { start: toMinutes(turn.start), end: toMinutes(turn.end), tag: 'Back-to-back' });
        if (!tried) Object.assign(exam, c.status === 'Awaiting approval' ? { tone: 'waiting', tag: 'Waiting for approval' } : { tone: 'moved' });
      } else if (plan && !tried) {
        exam.tone = 'plain';
      }
      exams.set(exam.id, exam);
    });
  }
  return [...exams.values()].sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? 1440) - (b.start ?? 1440) || a.courseCode.localeCompare(b.courseCode));
}

// The time the exams of a case share: the one both sit in (or, for three or more, from the first
// shared minute to the last). on: false once it has a way to be sat, so its mark can fade out.
export function clashMarks({ cases = [], trying = null }) {
  return cases
    .filter((c) => c.status !== 'Resolved' && c.exams.length > 1)
    .map((c) => {
      const spans = c.exams.map((e) => [toMinutes(e.startTime), toMinutes(e.startTime) + e.durationMinutes]);
      let [start, end] = [Infinity, -Infinity];
      spans.forEach((a, i) => spans.slice(i + 1).forEach((b) => {
        const [from, to] = [Math.max(a[0], b[0]), Math.min(a[1], b[1])];
        if (from < to) [start, end] = [Math.min(start, from), Math.max(end, to)];
      }));
      return { caseId: c.id, date: c.exams[0].date, start, end, examIds: c.exams.map((e) => String(e.id)), on: c.status === 'Open' && !(trying?.caseId === c.id && trying.plan) };
    })
    .filter((m) => m.start < m.end);
}

// --- The weeks shown --------------------------------------------------------------------------

// The weeks from the last day to choose to the last exam of this kind, then the weeks an exam can
// move to (the make-up week, or the finals for an alternate midterm), each run under a heading.
// -> [{ start, heading, target }]
export function calendarWeeks({ kind, rows = [], cases = [], plans = [] }) {
  const ofKind = cases.filter((c) => c.kind === kind && c.status !== 'Resolved');
  const inCase = new Set(ofKind.flatMap((c) => c.exams.map((e) => String(e.id))));
  const main = [
    ...rows.filter((r) => r.kind === kind && !inCase.has(String(r.id))).map((r) => r.date),
    ...cases.filter((c) => c.kind === kind).flatMap((c) => c.exams.map((e) => e.date)),
    ...ofKind.filter((c) => c.status === 'Open').map((c) => c.deadline),
  ].sort();
  if (!main.length) return [];
  const weeks = [];
  const last = weekStart(main.at(-1));
  for (let w = weekStart(main[0]); w <= last; w = addDays(w, 7)) weeks.push({ start: w, heading: null, target: false });

  const targets = [...new Set([...plans.filter((p) => p.valid).flatMap((p) => p.moved), ...ofKind.flatMap((c) => c.choice?.moved ?? [])].map((m) => weekStart(m.date)))]
    .filter((w) => !weeks.some((x) => x.start === w))
    .sort();
  targets.forEach((w, i) => {
    const follows = i > 0 && targets[i - 1] === addDays(w, -7);
    let end = w;
    while (targets.includes(addDays(end, 7))) end = addDays(end, 7);
    const range = rangeLabel(w, addDays(end, 6));
    weeks.push({ start: w, target: true, heading: follows ? null : kind === 'final' ? `Make-up week, ${range}` : `Finals, ${range}` });
  });
  return weeks;
}

// Every week of a student's exam timetable: the midterms, the finals, then the make-up finals they
// moved to, each run under its own heading. A week belongs to the first run that has it.
export function timetableWeeks(exams) {
  const runs = [
    ['midterm', 'Midterms', exams.filter((e) => e.run === 'midterm')],
    ['final', 'Finals', exams.filter((e) => e.run === 'final')],
    ['makeup', 'Make-up finals', exams.filter((e) => e.run === 'makeup')],
  ];
  const weeks = [];
  for (const [kind, name, own] of runs) {
    if (!own.length) continue;
    const days = own.map((e) => e.date).sort();
    const run = [];
    for (let w = weekStart(days[0]); w <= days.at(-1); w = addDays(w, 7)) if (!weeks.some((x) => x.start === w)) run.push(w);
    run.forEach((start, i) => weeks.push({ start, kind, target: false, heading: i ? null : `${name}, ${rangeLabel(start, addDays(run.at(-1), 6))}` }));
  }
  return weeks.sort((a, b) => a.start.localeCompare(b.start));
}

// The hours an open week shows: whole hours around every exam and every way it could move
export function calendarHours(exams, clashes = [], plans = []) {
  const times = exams.filter((e) => e.start !== null).flatMap((e) => [e.start, e.end]);
  for (const c of clashes) {
    const start = Math.min(...c.exams.map((e) => toMinutes(e.startTime)));
    times.push(start, start + Math.max(0, ...plans.filter((p) => p.valid).map((p) => p.totalMinutes ?? 0)));
  }
  for (const m of plans.flatMap((p) => p.moved)) if (m.startTime) times.push(toMinutes(m.startTime), toMinutes(m.startTime) + (m.durationMinutes ?? 180));
  return { from: Math.floor(Math.min(9 * 60, ...times) / 60), to: Math.ceil(Math.max(15 * 60, ...times) / 60) };
}

// --- The drawing ------------------------------------------------------------------------------

const NUMBER = 31; // the day's number, above its exams
const BAR = 40; // a closed exam: its course and its time
const GAP = 4;
const BAND = 16; // room for the clash mark between two closed exams
const TAG = 18;
const EMPTY = 64; // a week with no exams
const HEADING = 41;
const OPEN_TOP = 54; // number and tag, above the first hour
const LABEL = 42; // what a course and its time need inside an open bar

// Exams that share time on one day, side by side -> Map id -> { column, columns }
function sideBySide(exams) {
  const places = new Map();
  let group = [];
  let until = -1;
  const close = () => group.forEach((e, column) => places.set(e.id, { column, columns: group.length }));
  for (const e of exams.filter((x) => x.start !== null)) {
    if (e.start >= until) {
      close();
      group = [];
    }
    group.push(e);
    until = Math.max(until, e.end);
  }
  close();
  return places;
}

// Positions in px (top, height) and in days (left and width, out of 7).
// openWeek: the start of the open week, or null. view 'week' shows only that week.
export function layoutCalendar({ weeks, exams, marks = [], view = 'month', openWeek = null, hours, tags = new Map() }) {
  const hour = view === 'week' ? 58 : 44;
  const y = (minutes) => ((minutes - hours.from * 60) / 60) * hour;
  const rows = [];
  const bars = [];
  const bands = [];
  let top = 0;

  for (const week of weeks) {
    const isOpen = week.start === openWeek;
    const shown = view === 'month' || isOpen;
    const headingShown = Boolean(week.heading) && view === 'month';
    const headingTop = top;
    if (headingShown) top += HEADING;

    const days = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(week.start, i);
      const own = exams.filter((e) => e.date === date);
      const mark = marks.find((m) => m.on && m.date === date);
      return { date, exams: own, mark, tag: tags.get(date) ?? null };
    });
    const untimed = Math.max(...days.map((d) => d.exams.filter((e) => e.start === null).length));
    const openTop = OPEN_TOP + untimed * (BAR + GAP);
    const stack = (d) => d.exams.length * (BAR + GAP) + (d.mark ? BAND - GAP : 0);
    const closedHeight = Math.max(EMPTY, ...days.filter((d) => d.exams.length).map((d) => NUMBER + stack(d) + (d.tag ? TAG : 0) + 4));
    const height = !shown ? 0 : isOpen ? openTop + (hours.to - hours.from) * hour + 10 : closedHeight;

    days.forEach((d, col) => {
      const places = sideBySide(d.exams);
      const marked = (e) => d.mark?.examIds.includes(e.id);
      let at = top + NUMBER;
      let noTime = 0;
      let inside = -1; // the lowest label inside the shared time, which the clash mark must not cover
      d.exams.forEach((e, i) => {
        const bar = { id: e.id, exam: e, week, shown, marked: Boolean(marked(e)), left: col, width: 1, pad: 3, top, height: 0 };
        if (shown && !isOpen) {
          Object.assign(bar, { top: at, height: BAR });
          at += BAR + (d.mark && marked(e) && i === d.exams.findIndex(marked) ? BAND : GAP);
        } else if (shown && e.start === null) {
          Object.assign(bar, { top: top + OPEN_TOP - 2 + noTime * (BAR + GAP), height: BAR });
          noTime += 1;
        } else if (shown) {
          const { column, columns } = places.get(e.id);
          const barTop = top + openTop + y(e.start);
          Object.assign(bar, { top: barTop, height: y(e.end) - y(e.start) - 2, left: col + column / columns, width: 1 / columns, pad: 7 });
          if (marked(e) && y(d.mark.start) - y(e.start) < LABEL) {
            if (y(e.end) - y(d.mark.end) >= LABEL) bar.pad = y(d.mark.end) - y(e.start) + 5;
            else inside = Math.max(inside, barTop + LABEL + 2);
          }
        }
        bars.push(bar);
      });
      for (const mark of marks.filter((m) => m.date === d.date)) {
        const firstBar = bars.find((b) => b.id === d.exams.find((e) => mark.examIds.includes(e.id))?.id);
        const band = { ...mark, shown: shown && mark.on, left: col, width: 1, top, height: 0 };
        if (shown && !isOpen) Object.assign(band, { top: (firstBar?.top ?? top + NUMBER) + BAR - 2, height: BAND + 4 });
        else if (shown) {
          const bottom = top + openTop + y(mark.end) - 2;
          const from = Math.min(Math.max(top + openTop + y(mark.start), inside), bottom - 20);
          Object.assign(band, { top: from, height: bottom - from });
        }
        bands.push(band);
      }
      d.tagTop = isOpen ? 29 : d.exams.length ? NUMBER + 2 + stack(d) : 32;
    });

    rows.push({
      ...week, end: addDays(week.start, 6), open: isOpen, shown, top, height, days, headingTop, headingHeight: headingShown ? HEADING : 0,
      canOpen: week.target || days.some((d) => d.exams.length),
      hours: Array.from({ length: hours.to - hours.from }, (_, i) => ({ minutes: (hours.from + i) * 60, top: isOpen ? openTop + i * hour : 40 + i * 6 })),
    });
    top += height;
  }
  return { rows, bars, bands, height: top };
}

// --- The staff calendar -----------------------------------------------------------------------
// Staff see every course at once, so many exams share a time. Each time of a day is one block, with
// a small chip for each thing in it: an exam, or exams that clash.

const CHIP = 26;
const CHIP_GAP = 4;
const SLOT_LABEL = 20;
const SLOT_GAP = 6;
const SLOT_END = 4;

// The weeks from the first to the last day; a long empty stretch between two of them is left out
export function scheduleWeeks(items) {
  const used = [...new Set(items.map((i) => weekStart(i.date)))].sort();
  return used.flatMap((start, i) => {
    const before = [];
    if (i > 0) for (let w = addDays(used[i - 1], 7); w < start; w = addDays(w, 7)) before.push({ start: w, heading: null, target: false });
    return [...(before.length > 2 ? [] : before), { start, heading: null, target: false }];
  });
}

// Student clashes of the same exams are one thing on the calendar, with everyone who has it.
// clashes: [{ exams }] -> [{ id, date, start, end, label, exams, people: [the clashes] }]
export function groupClashes(clashes, stateOf = () => '') {
  const groups = new Map();
  for (const clash of clashes) {
    if (!clash.exams.length) continue;
    const exams = [...clash.exams].sort((a, b) => a.courseCode.localeCompare(b.courseCode));
    const state = stateOf(clash);
    const id = [...exams.map((e) => String(e.id)), state].filter(Boolean).join('-');
    const start = Math.min(...exams.map((e) => toMinutes(e.startTime)));
    const group = groups.get(id) ?? {
      id, state, exams, date: exams[0].date, start, label: exams.map((e) => e.courseCode).join(' + '), people: [],
      end: clash.choice?.totalMinutes ? start + clash.choice.totalMinutes : Math.max(...exams.map((e) => toMinutes(e.startTime) + e.durationMinutes)),
    };
    group.people.push(clash);
    groups.set(id, group);
  }
  return [...groups.values()];
}

// items: [{ id, date, start, end, label }]; perRow: how many chips fit beside each other in a day.
// Positions like layoutCalendar's, with the blocks (slots) and the chips on them.
export function layoutSchedule({ weeks, items, view = 'month', openWeek = null, hours, tags = new Map(), perRow = 2 }) {
  const weekSlots = new Map(weeks.map((week) => {
    const days = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(week.start, i);
      const slots = new Map();
      for (const item of items.filter((x) => x.date === date)) {
        const id = `${date}-${item.start}-${item.end}`;
        if (!slots.has(id)) slots.set(id, { id, start: item.start, end: item.end, items: [] });
        slots.get(id).items.push(item);
      }
      const list = [...slots.values()].sort((a, b) => a.start - b.start || a.end - b.end);
      for (const slot of list) slot.items.sort((a, b) => a.label.localeCompare(b.label));
      return { date, slots: list, places: sideBySide(list), tag: tags.get(date) ?? null };
    });
    return [week.start, days];
  }));
  const rowsIn = (slot, beside) => Math.ceil(slot.items.length / beside);
  const need = (slot, beside) => SLOT_LABEL + rowsIn(slot, beside) * (CHIP + CHIP_GAP) + SLOT_END;
  const besideIn = (day, slot) => (day.places.get(slot.id).columns > 1 ? 1 : perRow);
  // An hour of the open week is tall enough for the fullest block to show all its chips
  const hour = Math.ceil(Math.max(view === 'week' ? 58 : 44, ...(weekSlots.get(openWeek) ?? []).flatMap((d) => d.slots.map((x) => (need(x, besideIn(d, x)) + 2) / ((x.end - x.start) / 60)))));

  const rows = [];
  const slots = [];
  const chips = [];
  let top = 0;
  for (const week of weeks) {
    const isOpen = week.start === openWeek;
    const shown = view === 'month' || isOpen;
    const days = weekSlots.get(week.start);
    const stack = (d) => d.slots.reduce((sum, x) => sum + need(x, perRow) + SLOT_GAP, 0);
    const closedHeight = Math.max(EMPTY, ...days.filter((d) => d.slots.length).map((d) => NUMBER + stack(d) + (d.tag ? TAG : 0)));
    const height = !shown ? 0 : isOpen ? OPEN_TOP + (hours.to - hours.from) * hour + 10 : closedHeight;
    days.forEach((d, col) => {
      let at = top + NUMBER;
      for (const x of d.slots) {
        const { column, columns } = isOpen ? d.places.get(x.id) : { column: 0, columns: 1 };
        const beside = isOpen ? besideIn(d, x) : perRow;
        const box = { id: x.id, start: x.start, end: x.end, shown, left: col + column / columns, width: 1 / columns, top, height: 0 };
        if (shown && isOpen) Object.assign(box, { top: top + OPEN_TOP + ((x.start - hours.from * 60) / 60) * hour, height: ((x.end - x.start) / 60) * hour - 2 });
        else if (shown) {
          Object.assign(box, { top: at, height: need(x, perRow) });
          at += box.height + SLOT_GAP;
        }
        slots.push(box);
        x.items.forEach((item, i) => chips.push({
          id: item.id, item, shown, left: box.left + (i % beside) * (box.width / beside), width: box.width / beside,
          top: shown ? box.top + SLOT_LABEL + Math.floor(i / beside) * (CHIP + CHIP_GAP) : top, height: shown ? CHIP : 0,
          first: i % beside === 0, last: i % beside === beside - 1,
        }));
      }
      d.tagTop = isOpen ? 29 : d.slots.length ? NUMBER + stack(d) - 2 : 32;
    });
    rows.push({
      ...week, end: addDays(week.start, 6), open: isOpen, shown, top, height, days, headingTop: top, headingHeight: 0,
      canOpen: days.some((d) => d.slots.length), count: days.reduce((sum, d) => sum + d.slots.reduce((n, x) => n + x.items.length, 0), 0),
      hours: Array.from({ length: hours.to - hours.from }, (_, i) => ({ minutes: (hours.from + i) * 60, top: isOpen ? OPEN_TOP + i * hour : 40 + i * 6 })),
    });
    top += height;
  }
  return { rows, slots, chips, height: top };
}
