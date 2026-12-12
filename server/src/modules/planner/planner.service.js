// Semester planner: how busy each week of the current term is for one student. Official items come
// from the student's timetable (weekly classes) and published exam timetable; personal items from
// their Google Calendar (quizzes, deadlines, projects they added, with their real times). The weekly
// classes the website copies into Google are skipped there, so a class is counted once.
import { getCurrentTerm } from '../academicTerms/academicTerms.service.js';
import { getScheduleView } from '../schedules/schedules.service.js';
import { getTimetable } from '../exams/exams.service.js';
import { listMyEvents } from '../calendar-sync/calendar-sync.service.js';
import { MAX_RANGE_DAYS } from '../calendar-sync/calendar-sync.rules.js';
import { cairoCalendarDate } from '../../core/utils/cairoDate.js';
import { AppError, NotFoundError } from '../../core/errors/AppError.js';
import { buildSemesterLoad, dateChunks } from './planner.rules.js';

// A part that may be missing without stopping the rest (no processed schedule yet, no published
// exams): its empty value instead of the error
async function orEmpty(promise, empty) {
  try {
    return await promise;
  } catch (err) {
    if (err instanceof AppError) return empty;
    throw err;
  }
}

// The student's Google events over the whole range, read in pieces of at most MAX_RANGE_DAYS days
async function googleEvents(userId, from, to) {
  const pieces = await Promise.all(dateChunks(from, to, MAX_RANGE_DAYS).map((range) => listMyEvents(userId, range)));
  return pieces.flatMap((piece) => piece.events);
}

// user: req.user (a student). -> { term, today, levels, currentWeek, peakWeek, weeks }
export async function getSemesterLoad(user, now = new Date()) {
  const term = await getCurrentTerm(now);
  if (!term) throw new NotFoundError('No term is running right now');

  const teaching = { start: cairoCalendarDate(term.teachingStartDate), end: cairoCalendarDate(term.teachingEndDate) };
  const termEnd = cairoCalendarDate(term.endDate);
  const [schedule, timetable, events] = await Promise.all([
    orEmpty(getScheduleView(user.id, term._id, user), { slots: [] }),
    orEmpty(getTimetable(user, { termId: term._id }, now), { rows: [] }),
    googleEvents(user.id, teaching.start, termEnd),
  ]);

  const today = cairoCalendarDate(now);
  const load = buildSemesterLoad({
    teaching,
    termEnd,
    today,
    slots: schedule.slots ?? [],
    exams: timetable.rows ?? [],
    events,
  });
  return { term: { id: term._id, name: term.name }, today, ...load };
}
