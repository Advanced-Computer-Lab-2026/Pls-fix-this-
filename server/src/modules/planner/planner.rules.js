// Semester planner rules (pure): how busy each week of a term is, from the official items (weekly
// classes from the timetable, published exams) and the student's own Google Calendar events
// (quizzes, deadlines, projects...). Plain data in, plain answer out; days are "YYYY-MM-DD" in Cairo.

// Points per item: a rough "how much work" score, so one week can be compared with another
export const POINTS = {
  class: 1, // one class slot (lecture, tutorial or lab) in a week
  final: 8,
  makeup: 8,
  midterm: 6,
  exam: 6,
  project: 4,
  presentation: 4,
  quiz: 3,
  deadline: 3,
  event: 1, // anything else on the student's calendar
};

// A week's level by its total points (the dashed lines on the chart)
export const LEVELS = { moderate: 18, high: 28, peak: 38 };

export function levelOf(total) {
  if (total >= LEVELS.peak) return 'peak';
  if (total >= LEVELS.high) return 'high';
  if (total >= LEVELS.moderate) return 'moderate';
  return 'light';
}

// ---------- Days ----------

const DAY_MS = 86_400_000;
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const utc = (ymd) => Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10)));

export const addDays = (ymd, days) => new Date(utc(ymd) + days * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (from, to) => Math.round((utc(to) - utc(from)) / DAY_MS);
export const dayName = (ymd) => DAY_NAMES[new Date(utc(ymd)).getUTCDay()];

// A range cut into pieces of at most max days (Google is read at most 31 days at a time)
export function dateChunks(from, to, max) {
  const chunks = [];
  for (let start = from; start <= to; start = addDays(start, max)) {
    const end = addDays(start, max - 1);
    chunks.push({ from: start, to: end < to ? end : to });
  }
  return chunks;
}

// The week (1, 2, ...) a day falls in, counted from the first teaching day; null before it
export function weekOf(teachingStart, ymd) {
  const days = daysBetween(teachingStart, ymd);
  return days < 0 ? null : Math.floor(days / 7) + 1;
}

// ---------- Google events ----------

const COURSE_CODE = /\b([A-Z]{2,5})\s?(\d{3})\b/;
const KINDS = [
  ['final', /\bfinals?\b/],
  ['midterm', /\bmid[\s-]?terms?\b/],
  ['quiz', /\bquiz(zes)?\b/],
  ['presentation', /\b(presentation|demo|defen[cs]e)\b/],
  ['project', /\b(project|milestone)\b/],
  ['deadline', /\b(assignment|sheet|homework|hw|report|due|deadline|submission|submit)\b/],
  ['exam', /\bexams?\b/],
];

// "CSEN 701 quiz 2" -> "CSEN701"; null when the title names no course
export function courseCodeIn(title = '') {
  const match = COURSE_CODE.exec(title.toUpperCase());
  return match ? `${match[1]}${match[2]}` : null;
}

const compact = (code = '') => code.replace(/\s+/g, '').toUpperCase();

// What a calendar event is, from its title: 'quiz', 'deadline', 'final'... or 'event'
export function kindOf(title = '') {
  const lower = title.toLowerCase();
  return KINDS.find(([, pattern]) => pattern.test(lower))?.[0] ?? 'event';
}

const EXAM_KINDS = new Set(['final', 'midterm', 'exam']);

// True when an event is the same exam as an official one (same day, and the same course when the
// title names one): the student copied it into their calendar, so it is counted once
export function duplicatesExam(event, kind, exams) {
  if (!EXAM_KINDS.has(kind)) return false;
  const day = String(event.start).slice(0, 10);
  const code = courseCodeIn(event.title);
  return exams.some((exam) => exam.date === day && (!code || compact(exam.courseCode) === code));
}

// A Google event as a planner item, or null when it is not counted: the weekly classes the website
// syncs (gucClass, already counted from the timetable), and copies of official exams
export function personalItem(event, exams = []) {
  if (!event?.start || event.gucClass) return null;
  const kind = kindOf(event.title);
  if (duplicatesExam(event, kind, exams)) return null;
  const start = String(event.start);
  const end = event.end ? String(event.end) : null;
  return {
    title: event.title,
    kind,
    source: 'personal',
    date: start.slice(0, 10),
    startTime: event.allDay ? null : start.slice(11, 16) || null,
    endTime: event.allDay || !end ? null : end.slice(11, 16) || null,
    points: POINTS[kind],
  };
}

// ---------- Official items ----------

const EXAM_KIND = { midterm: 'midterm', final: 'final', makeup: 'makeup', alternate_midterm: 'midterm' };

// A row of the student's exam timetable as a planner item (null without a day)
export function examItem(row) {
  if (!row?.date) return null;
  const kind = EXAM_KIND[row.arrangement] ?? EXAM_KIND[row.kind] ?? 'exam';
  return {
    title: `${row.courseCode} ${row.label ?? 'Exam'}`.trim(),
    kind,
    source: 'official',
    date: row.date,
    startTime: row.startTime ?? null,
    endTime: row.endTime ?? null,
    points: POINTS[kind],
  };
}

// How many class slots fall in a week: each weekly slot (day "Sat".."Thu") counts on its day when
// that day is a teaching day
export function classesInWeek(slots, weekStart, teaching) {
  let count = 0;
  for (let offset = 0; offset < 7; offset += 1) {
    const day = addDays(weekStart, offset);
    if (day < teaching.start || day > teaching.end) continue;
    const name = dayName(day);
    count += slots.filter((slot) => slot.day === name).length;
  }
  return count;
}

// ---------- The semester ----------

const byTime = (a, b) => a.date.localeCompare(b.date) || (a.startTime ?? '').localeCompare(b.startTime ?? '');

// The weeks to show: from the first teaching day to the end of teaching, or later when an item
// (a final, a deadline) falls after it, never past the end of the term
export function weekCount({ teaching, termEnd }, items) {
  const lastItem = items.map((item) => item.date).filter((day) => day <= termEnd).sort().at(-1);
  const last = lastItem && lastItem > teaching.end ? lastItem : teaching.end;
  return Math.max(1, weekOf(teaching.start, last));
}

// The semester's weeks with their points and items.
// input: { teaching: { start, end }, termEnd, today, slots, exams (timetable rows), events (Google) }
export function buildSemesterLoad({ teaching, termEnd, today, slots = [], exams = [], events = [] }) {
  const official = exams.map(examItem).filter(Boolean);
  const personal = events.map((event) => personalItem(event, exams)).filter(Boolean);
  const items = [...official, ...personal].filter((item) => item.date >= teaching.start && item.date <= termEnd);
  const total = weekCount({ teaching, termEnd }, items);

  const weeks = Array.from({ length: total }, (_, index) => {
    const from = addDays(teaching.start, index * 7);
    const to = addDays(from, 6);
    const inWeek = items.filter((item) => item.date >= from && item.date <= to).sort(byTime);
    const classes = classesInWeek(slots, from, teaching);
    const sum = (source) => inWeek.filter((item) => item.source === source).reduce((acc, item) => acc + item.points, 0);
    const officialPoints = classes * POINTS.class + sum('official');
    const personalPoints = sum('personal');
    return {
      week: index + 1,
      from,
      to,
      classes,
      official: officialPoints,
      personal: personalPoints,
      total: officialPoints + personalPoints,
      level: levelOf(officialPoints + personalPoints),
      items: inWeek,
    };
  });

  const busiest = weeks.reduce((top, week) => (week.total > (top?.total ?? 0) ? week : top), null);
  const current = weekOf(teaching.start, today);
  return {
    levels: LEVELS,
    currentWeek: current && current <= total ? current : null,
    peakWeek: busiest?.week ?? null,
    weeks,
  };
}

// The same weeks for the assistant: short, without the points per item
export function semesterLoadForModel(load) {
  return {
    term: load.term?.name ?? null,
    today: load.today,
    currentWeek: load.currentWeek,
    peakWeek: load.peakWeek,
    levelsInPoints: load.levels,
    weeks: load.weeks.map(({ week, from, to, classes, official, personal, total, level, items }) => ({
      week,
      from,
      to,
      classes,
      points: { official, personal, total },
      level,
      items: items.map(({ title, source, date, startTime, endTime }) => ({ title, source, date, startTime, endTime })),
    })),
  };
}
