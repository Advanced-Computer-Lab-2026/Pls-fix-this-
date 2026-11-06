// Pure helpers for the home page: a schedule or a term in, what to show out. `now` is a parameter
// so they give the same answer for the same input.

const DAY_KEYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_NAMES = { Sun: 'Sunday', Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday' };
const DAY_MS = 24 * 3600 * 1000;

const byStart = (a, b) => a.startTime.localeCompare(b.startTime);

// "Good morning" until noon, "Good afternoon" until 5 pm, then "Good evening"
export function greetingFor(now = new Date()) {
  const hour = now.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

// "Mariam Hassan" -> "MH": the first letters of the first two names
export function initialsOf(name = '') {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}

// The names of the courses a student passed, each once, for the word field on Home
export function courseNamesOf(completedCourses = []) {
  return [...new Set(completedCourses.map((course) => course.courseName).filter(Boolean))];
}

// The schedule's classes on today's weekday, earliest first
export function todaysClasses(schedule, now = new Date()) {
  const key = DAY_KEYS[now.getDay()];
  return (schedule?.slots ?? []).filter((slot) => slot.day === key).sort(byStart);
}

// The first class after today, looking up to a week ahead: { dayName, slot } or null
export function nextClass(schedule, now = new Date()) {
  for (let ahead = 1; ahead <= 7; ahead += 1) {
    const key = DAY_KEYS[(now.getDay() + ahead) % 7];
    const slots = (schedule?.slots ?? []).filter((slot) => slot.day === key).sort(byStart);
    if (slots.length) return { dayName: ahead === 1 ? 'Tomorrow' : DAY_NAMES[key], slot: slots[0] };
  }
  return null;
}

// The next class from this moment: one later today, else the first on a following day.
// { when: 'Today' | 'Tomorrow' | weekday name, slot } or null
export function upcomingClass(schedule, now = new Date()) {
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const later = todaysClasses(schedule, now).find((slot) => slot.startTime > clock);
  if (later) return { when: 'Today', slot: later };
  const next = nextClass(schedule, now);
  return next ? { when: next.dayName, slot: next.slot } : null;
}

// Teaching week 1, 2, … while teaching is on; null before or after
export function currentWeek(term, now = new Date()) {
  const start = new Date(term.teachingStartDate);
  const end = new Date(term.teachingEndDate);
  if (Number.isNaN(start.getTime()) || now < start || now > end) return null;
  return Math.floor((now - start) / (7 * DAY_MS)) + 1;
}

// How many teaching weeks the term has (rounded up), or null when its dates are missing
export function teachingWeeks(term) {
  const span = new Date(term.teachingEndDate) - new Date(term.teachingStartDate);
  return Number.isNaN(span) || span <= 0 ? null : Math.ceil(span / (7 * DAY_MS));
}

const KEY_DATES = [
  ['registrationStartDate', 'Registration opens'],
  ['registrationEndDate', 'Registration closes'],
  ['advisingDeadline', 'Advising deadline'],
  ['swapDeadline', 'Group swap deadline'],
  ['teachingEndDate', 'Last teaching day'],
  ['endDate', 'Term ends'],
];

// The term's deadlines still ahead (today included), soonest first; soon = within a week
export function keyDatesOf(term, now = new Date(), limit = 4) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return KEY_DATES.map(([key, label]) => ({ key, label, date: new Date(term[key]) }))
    .filter(({ date }) => !Number.isNaN(date.getTime()) && date >= today)
    .sort((a, b) => a.date - b.date)
    .slice(0, limit)
    .map((entry) => ({ ...entry, soon: entry.date - today <= 7 * DAY_MS }));
}
