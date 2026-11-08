// Service: loads extra-hours requests and shapes them for the Coordinator (reqs 84, 85)
import ExtraHoursRequest from './extra-hours.model.js';
import { NotFoundError } from '../../core/errors/AppError.js';
import { escapeRegex } from '../../core/utils/escapeRegex.js';
import { findStudents } from '../users/users.service.js';
import { calcItemizedCost, evaluateEligibility, totalRequestedHours } from './extra-hours.rules.js';

const DEFAULT_PAGE_SIZE = 20;
const PERSON_FIELDS = 'fullName gucEmail studentId';

const person = (user) =>
  user ? { id: user._id, fullName: user.fullName, gucEmail: user.gucEmail } : null;

// Everything req 84 asks each request to show
function toRow(request) {
  const requestedHours = totalRequestedHours(request.courses);
  return {
    id: request._id,
    student: request.student
      ? { ...person(request.student), studentId: request.student.studentId }
      : null,
    requestedBy: person(request.requestedBy),
    courses: request.courses.map((c) => ({
      id: c.course,
      courseCode: c.courseCode,
      courseName: c.courseName,
      creditHours: c.creditHours,
      isRepeated: c.isRepeated,
    })),
    requestedHours,
    eligibility: evaluateEligibility(request.eligibilitySnapshot, requestedHours),
    cost: calcItemizedCost(request.courses),
    decision: request.decision,
    settlementOption: request.settlementOption,
    settlementStatus: request.settlementStatus,
    submittedAt: request.createdAt,
  };
}

// Req 84: all requests, newest first. Req 85: narrowed to students whose ID matches.
// page and limit are converted here: in Express 5 the validated query does not reach the controller.
export async function listRequests({ studentId, page, limit } = {}) {
  const pageNumber = Number(page) || 1;
  const pageSize = Number(limit) || DEFAULT_PAGE_SIZE;
  const term = typeof studentId === 'string' ? studentId.trim() : '';

  const filter = {};
  if (term) {
    const students = await findStudents({ studentId: new RegExp(escapeRegex(term), 'i') });
    filter.student = { $in: students.map((s) => s._id) };
  }

  const [requests, total] = await Promise.all([
    ExtraHoursRequest.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((pageNumber - 1) * pageSize)
      .limit(pageSize)
      .populate('student', PERSON_FIELDS)
      .populate('requestedBy', PERSON_FIELDS)
      .lean(),
    ExtraHoursRequest.countDocuments(filter),
  ]);

  return {
    rows: requests.map(toRow),
    pagination: { page: pageNumber, limit: pageSize, total, totalPages: Math.ceil(total / pageSize) },
  };
}

// Req 84: one request with its decision note and full status history
export async function getRequest(id) {
  const request = await ExtraHoursRequest.findById(id)
    .populate('student', PERSON_FIELDS)
    .populate('requestedBy', PERSON_FIELDS)
    .lean();
  if (!request) throw new NotFoundError('Extra-hours request not found');

  return {
    ...toRow(request),
    decisionNote: request.decisionNote ?? null,
    decidedBy: request.decidedBy ?? null,
    decidedAt: request.decidedAt ?? null,
    statusHistory: request.statusHistory,
    updatedAt: request.updatedAt,
  };
}
