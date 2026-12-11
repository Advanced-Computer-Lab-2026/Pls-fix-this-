import PersonalDeadline from './personalDeadline.model.js';
import Exam from '../exams/exams.model.js';
import { listTerms } from '../academicTerms/academicTerms.service.js';
import { getScheduleView } from '../schedules/schedules.service.js';
import { pickCurrentTerm } from '../chatbot/chatbot.rules.js';
import { cairoCalendarDate } from '../../core/utils/cairoDate.js';
import { AppError, NotFoundError } from '../../core/errors/AppError.js';

const DATE_FIELDS = ['registrationEndDate', 'advisingDeadline', 'swapDeadline', 'teachingEndDate', 'endDate'];
// Academic-term dates are Mongo Date objects, while exams and personal deadlines use Cairo
// calendar strings. Normalize both to the same YYYY-MM-DD representation before comparing them.
const asDate = (value) => value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
const dayName = (date) => new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', weekday: 'short' }).format(new Date(`${date}T12:00:00Z`));
const termFor = async () => {
  const term = pickCurrentTerm(await listTerms());
  if (!term) throw new NotFoundError('There is no current academic term.');
  return term;
};
const ensureDateInTerm = (term, date) => {
  if (date < asDate(term.startDate) || date > asDate(term.endDate)) throw new AppError(400, 'Personal deadlines must be inside the current term.');
};

async function eventsFor(user, profile, term) {
  const [schedule, exams, deadlines] = await Promise.all([
    getScheduleView(user.id, term._id, user).catch(() => ({ slots: [] })),
    Exam.find({ term: term._id }).populate('course', 'code name').lean(),
    PersonalDeadline.find({ student: user.id, term: term._id, status: 'Active' }).sort({ date: 1 }).lean(),
  ]);
  const events = [];
  for (const slot of schedule.slots ?? []) events.push({ date: slot.date ?? null, type: 'Class', title: slot.courseName ?? slot.courseCode, day: slot.day });
  for (const exam of exams) events.push({ date: exam.date, type: exam.kind === 'final' ? 'Final' : 'Midterm', title: `${exam.course?.code ?? 'Course'} ${exam.kind}` });
  for (const field of DATE_FIELDS) if (term[field]) events.push({ date: asDate(term[field]), type: 'Official deadline', title: field.replace(/Date$/, '').replace(/[A-Z]/g, (x) => ` ${x}`).trim() });
  for (const item of deadlines) events.push({ date: item.date, type: 'Personal', title: item.title, category: item.category, id: String(item._id) });
  return events.filter((event) => event.date || event.day);
}

function levelFor(events) {
  const major = events.filter((event) => ['Midterm', 'Final', 'Official deadline'].includes(event.type)).length;
  const total = events.length;
  if (major >= 2 || total >= 5) return 'Peak';
  if (major === 1 || total >= 3) return 'High';
  if (total >= 1) return 'Moderate';
  return 'Light';
}

export async function getPlanner(user, profile) {
  const term = await termFor();
  const events = await eventsFor(user, profile, term);
  const start = new Date(asDate(term.startDate));
  const end = new Date(asDate(term.endDate));
  const days = [];
  for (let cursor = new Date(start); cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    const date = cursor.toISOString().slice(0, 10);
    const dayEvents = events.filter((event) => event.date === date || (!event.date && event.day === dayName(date)));
    days.push({ date, day: dayName(date), level: levelFor(dayEvents), events: dayEvents.map(({ id, title, type, category }) => ({ id, title, type, category })) });
  }
  const activeDays = days.filter((day) => day.events.length > 0);
  const firstDate = new Date(`${days[0].date}T12:00:00Z`);
  const firstMondayOffset = (firstDate.getUTCDay() + 6) % 7;
  const firstMonday = new Date(firstDate.getTime() - firstMondayOffset * 86400000);
  const weeks = Array.from({ length: Math.ceil((days.length + firstMondayOffset) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, weekday) => days.find((day) => {
      const offset = Math.round((new Date(`${day.date}T12:00:00Z`) - firstMonday) / 86400000);
      return offset === week * 7 + weekday;
    }) ?? null)
  );
  return {
    term: { id: String(term._id), name: term.name, startDate: asDate(term.startDate), endDate: asDate(term.endDate) },
    days,
    weeks,
    activeDays: activeDays.map(({ date, day, level, events }) => ({ date, day, level, events })),
    activeEventCount: activeDays.reduce((count, day) => count + day.events.length, 0),
    legend: ['Light', 'Moderate', 'High', 'Peak'],
  };
}

export async function getWeek(user, profile, date = cairoCalendarDate()) {
  const planner = await getPlanner(user, profile);
  const at = new Date(`${date}T12:00:00Z`); const monday = new Date(at); monday.setUTCDate(at.getUTCDate() - ((at.getUTCDay() + 6) % 7));
  const dates = Array.from({ length: 7 }, (_, i) => new Date(monday.getTime() + i * 86400000).toISOString().slice(0, 10));
  return { ...planner, view: 'week', days: planner.days.filter((day) => dates.includes(day.date)) };
}

export async function getDay(user, profile, date = cairoCalendarDate()) {
  const planner = await getPlanner(user, profile); return { ...planner, view: 'day', days: planner.days.filter((day) => day.date === date) };
}

export async function createDeadline(user, input) {
  const term = await termFor(); ensureDateInTerm(term, input.date);
  const item = await PersonalDeadline.create({ ...input, student: user.id, term: term._id, status: 'Pending' });
  return { requiresConfirmation: true, deadline: { id: String(item._id), title: item.title, date: item.date, category: item.category, note: item.note }, message: 'Please confirm this deadline to save it.' };
}

export async function updateDeadline(user, { id, ...changes }) {
  const item = await PersonalDeadline.findOne({ _id: id, student: user.id }); if (!item) throw new NotFoundError('Personal deadline not found.');
  if (changes.date) { const term = await termFor(); ensureDateInTerm(term, changes.date); }
  Object.assign(item, changes, { status: changes.status ?? 'Active' }); await item.save(); return item.toObject();
}
export async function deleteDeadline(user, id) { const result = await PersonalDeadline.deleteOne({ _id: id, student: user.id }); if (!result.deletedCount) throw new NotFoundError('Personal deadline not found.'); return { deleted: true, id }; }
