// Service: records and lists schedule processing / reopening actions (reqs 123, 124)
import ScheduleActivity from './activity-history.model.js';
import { AppError, NotFoundError } from '../../core/errors/AppError.js';
import { findUserById, findStudentByStudentId } from '../users/users.service.js';
import { buildDateRange } from './activity-history.rules.js';

const DEFAULT_PAGE_SIZE = 20;

// Writer for Team 4 (Shared Contracts: "Activity history writer"). Call it from the process (81)
// and reopen (82) actions AFTER the schedule is saved:
//   await logScheduleAction(schedule, 'processed', req.user)
//   await logScheduleAction(schedule, 'reopened', req.user, reason)
// staff is the logged-in user: { id, name, email, role }
export async function logScheduleAction(schedule, action, staff, reason) {
  const student = await findUserById(schedule.student);
  if (!student) throw new NotFoundError('Student not found');
  if (!staff?.id) throw new AppError(400, 'The staff member who acted is required');

  return ScheduleActivity.create({
    student: student._id,
    studentId: student.studentId,
    schedule: schedule._id,
    scheduleVersion: schedule.version ?? 0,
    action,
    staff: { userId: staff.id, name: staff.name, email: staff.email, role: staff.role },
    reason,
  });
}

function toRow(entry) {
  return {
    id: entry._id,
    studentId: entry.studentId,
    action: entry.action,
    scheduleVersion: entry.scheduleVersion,
    staff: { fullName: entry.staff.name, gucEmail: entry.staff.email, role: entry.staff.role },
    reopenReason: entry.reason ?? null,
    occurredAt: entry.createdAt,
  };
}

// The page of entries matching the query, newest first. baseFilter narrows it (e.g. to one student).
// Query values are read as given: in Express 5 the validated query does not reach the controller.
async function findPage({ action, from, to, page, limit } = {}, baseFilter = {}) {
  const pageNumber = Number(page) || 1;
  const pageSize = Number(limit) || DEFAULT_PAGE_SIZE;

  const filter = { ...baseFilter };
  if (action) filter.action = action;
  const range = buildDateRange(from?.trim(), to?.trim());
  if (range) filter.createdAt = range;

  const [entries, total] = await Promise.all([
    ScheduleActivity.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((pageNumber - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    ScheduleActivity.countDocuments(filter),
  ]);

  return {
    rows: entries.map(toRow),
    pagination: { page: pageNumber, limit: pageSize, total, totalPages: Math.ceil(total / pageSize) },
  };
}

// Req 123, global history page: every advising student's entries (req 124 filters apply)
export function listActivity(query) {
  return findPage(query);
}

// Req 123, from a selected student's advising details: that student's entries only.
// studentId is the university ID (e.g. 58-1001), the same one the advising details page uses.
export async function listStudentActivity(studentId, query) {
  const student = await findStudentByStudentId(studentId);
  if (!student || student.studentType !== 'advising') throw new NotFoundError('Advising student not found');

  const { rows, pagination } = await findPage(query, { student: student._id });
  return {
    student: { id: student._id, studentId: student.studentId, fullName: student.fullName },
    rows,
    pagination,
  };
}
