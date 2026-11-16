// Service: reminders before the advising deadline (req 121). A scheduled job (and a staff "run now"
// action) looks at every term whose advising deadline (Team 3's term) is 3 days or 1 day away. Each
// Advisor gets an in-app reminder listing their advising students whose schedule is still open,
// and every active Coordinator gets the overall count. "Open" comes from Team 2's Sprint 1
// workflow-status calculator: everything not yet Processed.
import DeadlineReminder from './deadline-reminders.model.js';
import { listTerms } from '../academicTerms/academicTerms.service.js';
import { findStudents, findActiveCoordinators } from '../users/users.service.js';
import { loadWorkflowContext } from '../student_list/services/workflowContext.service.js';
import { calculateWorkflowStatus } from '../student_list/services/workflowStatus.service.js';
import { notifyUser } from '../notifications/notifications.service.js';
import {
  reminderDue, isOpenStatus, advisorReminder, coordinatorReminder,
} from './deadline-reminders.rules.js';

const DEFAULT_PAGE_SIZE = 20;

// Active advising students whose schedule is still open: [{ id, studentId, fullName, workflowStatus, advisorId }]
async function findOpenSchedules() {
  const students = await findStudents({ studentType: 'advising', isActive: true });
  const contexts = await loadWorkflowContext(students.map((s) => s._id));
  return students
    .map((student) => ({
      id: student._id,
      studentId: student.studentId,
      fullName: student.fullName,
      advisorId: student.advisorId?._id ?? student.advisorId ?? null,
      workflowStatus: calculateWorkflowStatus(student, contexts.get(String(student._id))).status,
    }))
    .filter((s) => isOpenStatus(s.workflowStatus));
}

// Records the reminder, then sends it. The record comes first so overlapping runs cannot both
// send it; a duplicate means it was already sent. Returns true when this run sent it.
async function remindOnce({ term, daysBefore, recipient, recipientRole, openSchedules }, notification) {
  try {
    await DeadlineReminder.create({ term, daysBefore, recipient, recipientRole, openSchedules });
  } catch (err) {
    if (err.code === 11000) return false;
    throw err;
  }
  await notifyUser(recipient, notification);
  return true;
}

// Req 121: sends the reminders that are due. Returns { terms: [{ term, daysBefore, openSchedules,
// advisorsReminded, coordinatorsReminded }] } (empty when no deadline is 3 days or 1 day away).
export async function runDeadlineReminders(now = new Date()) {
  const terms = await listTerms();
  const sent = await DeadlineReminder.find({ term: { $in: terms.map((t) => t._id) } }).select('term daysBefore').lean();
  const sentDaysOf = (termId) => [...new Set(sent.filter((r) => String(r.term) === String(termId)).map((r) => r.daysBefore))];

  const due = terms
    .map((term) => ({ term, days: reminderDue(term.advisingDeadline, now, sentDaysOf(term._id)) }))
    .filter(({ days }) => days != null);
  if (!due.length) return { terms: [] };

  // The same students are open for every term due now (the status calculator is not per term)
  const [open, coordinators] = await Promise.all([findOpenSchedules(), findActiveCoordinators()]);
  const byAdvisor = new Map();
  for (const s of open) {
    if (!s.advisorId) continue;
    const key = String(s.advisorId);
    byAdvisor.set(key, [...(byAdvisor.get(key) ?? []), s]);
  }

  const summary = [];
  for (const { term, days } of due) {
    const base = { termName: term.name, deadline: term.advisingDeadline, days };
    let advisorsReminded = 0;
    let coordinatorsReminded = 0;

    for (const [advisorId, students] of byAdvisor) {
      const notification = advisorReminder({ ...base, students });
      const reminder = { term: term._id, daysBefore: days, recipient: advisorId, recipientRole: 'advisor', openSchedules: students.length };
      if (await remindOnce(reminder, notification)) advisorsReminded += 1;
    }
    if (open.length) {
      const notification = coordinatorReminder({ ...base, students: open, advisorCount: byAdvisor.size });
      for (const coordinator of coordinators) {
        const reminder = { term: term._id, daysBefore: days, recipient: coordinator._id, recipientRole: 'coordinator', openSchedules: open.length };
        if (await remindOnce(reminder, notification)) coordinatorsReminded += 1;
      }
    }
    summary.push({
      term: { id: term._id, name: term.name, advisingDeadline: term.advisingDeadline },
      daysBefore: days, openSchedules: open.length, advisorsReminded, coordinatorsReminded,
    });
  }
  return { terms: summary };
}

// The scheduled job: same as running it by hand, with a line in the server log
export async function deadlineReminderJob() {
  const { terms } = await runDeadlineReminders();
  for (const t of terms) {
    console.log(`Advising-deadline reminders (${t.term.name}, ${t.daysBefore} day(s) before): ` +
      `${t.openSchedules} open schedules, ${t.advisorsReminded} Advisors and ${t.coordinatorsReminded} Coordinators reminded`);
  }
}

// The reminders sent so far, newest first (Coordinator / Administrator)
export async function listReminders({ page, limit } = {}) {
  const pageNumber = Number(page) || 1;
  const pageSize = Number(limit) || DEFAULT_PAGE_SIZE;
  const [reminders, total] = await Promise.all([
    DeadlineReminder.find()
      .sort({ createdAt: -1, _id: -1 })
      .skip((pageNumber - 1) * pageSize)
      .limit(pageSize)
      .populate('recipient', 'fullName gucEmail')
      .populate('term', 'academicYear season advisingDeadline')
      .lean(),
    DeadlineReminder.countDocuments(),
  ]);
  return {
    rows: reminders.map((r) => ({
      id: r._id,
      term: r.term ? { id: r.term._id, name: `${r.term.season} ${r.term.academicYear}`, advisingDeadline: r.term.advisingDeadline } : null,
      daysBefore: r.daysBefore,
      recipient: r.recipient ? { id: r.recipient._id, fullName: r.recipient.fullName, gucEmail: r.recipient.gucEmail } : null,
      recipientRole: r.recipientRole,
      openSchedules: r.openSchedules,
      sentAt: r.createdAt,
    })),
    pagination: { page: pageNumber, limit: pageSize, total, totalPages: Math.ceil(total / pageSize) },
  };
}
