// Rules: reminders before the advising deadline (req 121). Plain input in, answer out.
import { ADVISING_STATUS } from '../student_list/constants/workflowStatus.js';

const DAY = 24 * 60 * 60 * 1000;

// Reminders go out this many days before a term's advising deadline (most urgent last)
export const REMINDER_DAYS = [3, 1];

// A schedule "remains open" until it is processed (Team 2's Sprint 1 workflow status). A student
// with no draft yet (Not Started) is open too: their schedule still has to be built.
export const isOpenStatus = (status) => status !== ADVISING_STATUS.PROCESSED;

// Whole days left until the deadline, rounded up (an hour left counts as 1 day); <= 0 once passed
export const daysLeft = (deadline, now) => Math.ceil((new Date(deadline).getTime() - now.getTime()) / DAY) + 0; // + 0 turns -0 into 0

// The reminder due for a term now, as its number of days, or null.
// The most urgent window the deadline falls in, unless it was already sent: if the job missed the
// 3-day reminder and only 1 day is left, only the 1-day reminder goes out.
//   sentDays: the reminders already sent for this term, e.g. [3]
export function reminderDue(deadline, now, sentDays = []) {
  const left = daysLeft(deadline, now);
  if (left <= 0) return null;
  const windows = REMINDER_DAYS.filter((days) => left <= days);
  if (!windows.length) return null;
  const due = Math.min(...windows);
  return sentDays.includes(due) ? null : due;
}

// e.g. "Wednesday, 18 November 2026 at 23:59" in Cairo time
export function formatDeadline(deadline) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(deadline));
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const inDays = (days) => (days === 1 ? 'tomorrow' : `in ${days} days`);

// "Draft: 2, Not Started: 1" (largest first)
function statusBreakdown(students) {
  const counts = new Map();
  for (const s of students) counts.set(s.workflowStatus, (counts.get(s.workflowStatus) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([status, n]) => `${status}: ${n}`).join(', ');
}

// Req 121, for an Advisor: their advising students whose schedule is still open
//   students: [{ studentId, fullName, workflowStatus }]
export function advisorReminder({ termName, deadline, days, students }) {
  const list = students.slice(0, 10).map((s) => `${s.studentId} (${s.workflowStatus})`).join(', ');
  const more = students.length > 10 ? ` and ${students.length - 10} more` : '';
  return {
    title: `Advising deadline ${inDays(days)}`,
    message: `The ${termName} advising deadline is ${inDays(days)} (${formatDeadline(deadline)}). ` +
      `${plural(students.length, 'schedule')} of your advising students ${students.length === 1 ? 'is' : 'are'} still open: ${list}${more}.`,
  };
}

// Req 121, for a Coordinator: all open schedules, by status
export function coordinatorReminder({ termName, deadline, days, students, advisorCount }) {
  return {
    title: `Advising deadline ${inDays(days)}`,
    message: `The ${termName} advising deadline is ${inDays(days)} (${formatDeadline(deadline)}). ` +
      `${plural(students.length, 'advising schedule')} ${students.length === 1 ? 'is' : 'are'} still open` +
      `${advisorCount ? ` across ${plural(advisorCount, 'Advisor')}` : ''} (${statusBreakdown(students)}).`,
  };
}
