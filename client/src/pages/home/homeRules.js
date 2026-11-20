// Pure date logic for the home page: terms and dates in, answers out. No React, no API.

const DAY = 24 * 60 * 60 * 1000;

// Midnight of a date, so "days until" counts calendar days, not 24-hour blocks
function startOfDay(value) {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
}

// Whole calendar days from today to the date: 0 today, 1 tomorrow, negative if it has passed
export function daysUntil(value, now = new Date()) {
  return Math.round((startOfDay(value) - startOfDay(now)) / DAY);
}

// "today", "tomorrow", "in 3 days", "yesterday", "5 days ago"
export function relativeDay(value, now = new Date()) {
  const days = daysUntil(value, now);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'yesterday';
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

// The term running today, or else the next one to start; null if neither exists.
// Returns { term, running }
export function pickTerm(terms = [], now = new Date()) {
  const running = terms.find((t) => new Date(t.startDate) <= now && now <= new Date(t.endDate));
  if (running) return { term: running, running: true };
  const next = terms
    .filter((t) => new Date(t.startDate) > now)
    .sort((a, b) => new Date(a.startDate) - new Date(b.startDate))[0];
  return next ? { term: next, running: false } : null;
}

// How many days are left until a date: "Today", "1 day left", "55 days left"
export function daysLeft(value, now = new Date()) {
  const days = daysUntil(value, now);
  if (days <= 0) return 'Today';
  return days === 1 ? '1 day left' : `${days} days left`;
}

// The first term that starts after the given one ends (for the "Next: ..." line); null if none
export function termAfter(terms = [], term) {
  if (!term) return null;
  const end = new Date(term.endDate);
  return (
    terms
      .filter((t) => t._id !== term._id && new Date(t.startDate) >= end)
      .sort((a, b) => new Date(a.startDate) - new Date(b.startDate))[0] ?? null
  );
}

// Where teaching is: before it starts, the week it's in (with progress 0..1), or finished
export function teachingProgress(term, now = new Date()) {
  const start = new Date(term.teachingStartDate);
  const end = new Date(term.teachingEndDate);
  const totalWeeks = Math.max(1, Math.ceil((end - start) / (7 * DAY)));
  if (now < start) return { state: 'before', startsIn: daysUntil(start, now), totalWeeks };
  if (now > end) return { state: 'after', totalWeeks };
  const week = Math.min(totalWeeks, Math.floor((now - start) / (7 * DAY)) + 1);
  return { state: 'teaching', week, totalWeeks, progress: (now - start) / (end - start) };
}

// Every date an academic term has, with a name for people. A date the term doesn't have is skipped,
// so new optional dates (e.g. midterms) only need adding here
export const TERM_DATES = [
  { key: 'startDate', label: 'Term starts' },
  { key: 'registrationStartDate', label: 'Registration opens' },
  { key: 'registrationEndDate', label: 'Registration closes' },
  { key: 'advisingDeadline', label: 'Advising deadline' },
  { key: 'swapDeadline', label: 'Whole-schedule swap deadline' },
  { key: 'teachingStartDate', label: 'Teaching starts' },
  { key: 'teachingEndDate', label: 'Teaching ends' },
  { key: 'endDate', label: 'Term ends' },
];

// The ones "Coming up" lists: deadlines and turning points (not the term's own start)
const DEADLINES = TERM_DATES.filter(({ key }) => !['startDate', 'registrationStartDate'].includes(key));

// All of a term's dates in order, each marked past / next / upcoming (for the term page)
export function termTimeline(term, now = new Date()) {
  if (!term) return [];
  const dates = TERM_DATES.filter(({ key }) => term[key])
    .map(({ key, label }) => ({ key, label, date: term[key], days: daysUntil(term[key], now) }))
    .sort((a, b) => new Date(a.date) - new Date(b.date));
  const nextIndex = dates.findIndex((d) => d.days >= 0);
  return dates.map((d, i) => ({ ...d, status: d.days < 0 ? 'past' : i === nextIndex ? 'next' : 'upcoming' }));
}

export function upcomingDeadlines(term, now = new Date(), limit = 4) {
  if (!term) return [];
  return DEADLINES.filter(({ key }) => term[key] && daysUntil(term[key], now) >= 0)
    .map(({ key, label }) => ({ key, label, date: term[key], days: daysUntil(term[key], now) }))
    .sort((a, b) => a.days - b.days)
    .slice(0, limit);
}

// "Coming up": the dates still ahead in the term on screen and in the term after it, nearest
// first. Only dates the terms really have (TERM_DATES). The next term's dates carry its name,
// so they aren't mistaken for the current term's.
export function upcomingDates(current, next, now = new Date(), limit = 5) {
  const fromTerm = (term, list, termName) =>
    term
      ? list
          .filter(({ key }) => term[key] && daysUntil(term[key], now) >= 0)
          .map(({ key, label }) => ({
            key: `${term._id}-${key}`,
            label,
            termName,
            date: term[key],
            days: daysUntil(term[key], now),
          }))
      : [];
  return [...fromTerm(current, DEADLINES, null), ...fromTerm(next, TERM_DATES, next?.name)]
    .sort((a, b) => a.days - b.days)
    .slice(0, limit);
}

// ---------- Classes (schedule slots use the day names Sat … Thu) ----------
export const SLOT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_NAMES = { Sun: 'Sunday', Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday' };

// "HH:MM" -> minutes since midnight
export function minutesOf(time) {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

// One day's classes, earliest first
export function classesOn(slots = [], day) {
  return slots.filter((s) => s.day === day).sort((a, b) => a.startTime.localeCompare(b.startTime));
}

// Today's classes, with the one happening now and the next one marked
export function todaysClasses(slots = [], now = new Date()) {
  const day = SLOT_DAYS[now.getDay()];
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const classes = classesOn(slots, day);
  const current = classes.find((s) => minutesOf(s.startTime) <= nowMinutes && nowMinutes < minutesOf(s.endTime));
  // The next class to start (also while one is in progress)
  const next = classes.find((s) => minutesOf(s.startTime) > nowMinutes);
  return {
    day,
    classes: classes.map((s) => ({
      ...s,
      isNow: s === current,
      isNext: s === next,
      isDone: s !== current && minutesOf(s.endTime) <= nowMinutes,
    })),
  };
}

// The next day (after today) that has classes: { dayName, label: "tomorrow" / "in 3 days", classes }
export function nextClassDay(slots = [], now = new Date()) {
  for (let ahead = 1; ahead <= 7; ahead += 1) {
    const date = new Date(now);
    date.setDate(date.getDate() + ahead);
    const day = SLOT_DAYS[date.getDay()];
    const classes = classesOn(slots, day);
    if (classes.length) {
      return { dayName: DAY_NAMES[day], label: ahead === 1 ? 'tomorrow' : `in ${ahead} days`, classes };
    }
  }
  return null;
}

export function firstName(name = '') {
  return name.trim().split(/\s+/)[0] || 'there';
}
