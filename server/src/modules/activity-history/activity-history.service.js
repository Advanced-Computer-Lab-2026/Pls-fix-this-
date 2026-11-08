// Service: records and lists schedule processing / reopening actions (reqs 123, 124)
import ScheduleActivity from './activity-history.model.js';
import { AppError, NotFoundError } from '../../core/errors/AppError.js';
import { findUserById, findStudentByStudentId } from '../users/users.service.js';
import { escapeRegex } from '../../core/utils/escapeRegex.js';
import { toCsv } from '../../core/utils/toCsv.js';
import { renderTablesPdf } from '../../shared/services/pdf.service.js';
import {
  buildDateRange, MAX_SEARCH_LENGTH, EXPORT_LIMIT, EXPORT_COLUMNS, toExportLine, describeCriteria,
} from './activity-history.rules.js';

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

// The MongoDB filter for a query: req 124 (action, date range) AND req 125 (search).
// baseFilter narrows it further (e.g. to one student).
// Query values are read as given: in Express 5 the validated query does not reach the controller.
function buildFilter({ search, action, from, to } = {}, baseFilter = {}) {
  const filter = { ...baseFilter };
  if (action) filter.action = action;
  const range = buildDateRange(from?.trim(), to?.trim());
  if (range) filter.createdAt = range;

  // Req 125: partial, case-insensitive match on the student ID or the staff member's name or GUC email
  const term = typeof search === 'string' ? search.trim().slice(0, MAX_SEARCH_LENGTH) : '';
  if (term) {
    const pattern = new RegExp(escapeRegex(term), 'i');
    filter.$or = [{ studentId: pattern }, { 'staff.name': pattern }, { 'staff.email': pattern }];
  }
  return filter;
}

const newestFirst = { createdAt: -1, _id: -1 };

// The page of entries matching the query, newest first
async function findPage(query = {}, baseFilter = {}) {
  const pageNumber = Number(query.page) || 1;
  const pageSize = Number(query.limit) || DEFAULT_PAGE_SIZE;
  const filter = buildFilter(query, baseFilter);

  const [entries, total] = await Promise.all([
    ScheduleActivity.find(filter)
      .sort(newestFirst)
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
async function findAdvisingStudent(studentId) {
  const student = await findStudentByStudentId(studentId);
  if (!student || student.studentType !== 'advising') throw new NotFoundError('Advising student not found');
  return { id: student._id, studentId: student.studentId, fullName: student.fullName };
}

export async function listStudentActivity(studentId, query) {
  const student = await findAdvisingStudent(studentId);
  const { rows, pagination } = await findPage(query, { student: student.id });
  return { student, rows, pagination };
}

// --- Req 126: export the displayed history -----------------------------------------------------

// Every entry the list shows for this query (all pages, not only the current one), up to EXPORT_LIMIT
async function findAllForExport(query, baseFilter) {
  const entries = await ScheduleActivity.find(buildFilter(query, baseFilter))
    .sort(newestFirst)
    .limit(EXPORT_LIMIT + 1)
    .lean();
  return { rows: entries.slice(0, EXPORT_LIMIT).map(toRow), truncated: entries.length > EXPORT_LIMIT };
}

// A file the controller writes to the response: { fileName, contentType, write(stream) }
function buildFile({ rows, truncated }, query, { title, baseName, details = [] }) {
  const format = query.format === 'csv' ? 'csv' : 'pdf';
  const today = new Date().toISOString().slice(0, 10);
  const lines = rows.map(toExportLine);
  const note = truncated ? `Only the newest ${EXPORT_LIMIT} entries are included; narrow the filters to export the rest.` : undefined;

  if (format === 'csv') {
    const csv = toCsv(EXPORT_COLUMNS, lines);
    return { fileName: `${baseName}-${today}.csv`, contentType: 'text/csv; charset=utf-8', write: (stream) => stream.end(csv) };
  }
  return {
    fileName: `${baseName}-${today}.pdf`,
    contentType: 'application/pdf',
    write: (stream) =>
      renderTablesPdf(stream, {
        title,
        subtitle: 'Schedule processing and reopening actions (times in Cairo)',
        details: [...details, ...describeCriteria(query), ['Entries', String(lines.length)]],
        landscape: true,
        tables: [{ columns: EXPORT_COLUMNS, rows: lines, footer: note }],
      }),
  };
}

// Global history page export
export async function exportActivity(query = {}) {
  const result = await findAllForExport(query, {});
  return buildFile(result, query, { title: 'Schedule Activity History', baseName: 'schedule-activity-history' });
}

// One student's history export
export async function exportStudentActivity(studentId, query = {}) {
  const student = await findAdvisingStudent(studentId);
  const result = await findAllForExport(query, { student: student.id });
  return buildFile(result, query, {
    title: 'Schedule Activity History',
    baseName: `schedule-activity-history-${student.studentId}`,
    details: [['Student', `${student.fullName} (${student.studentId})`]],
  });
}