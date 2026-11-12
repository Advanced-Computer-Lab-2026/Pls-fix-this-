// Service: creates extra-hours requests (req 83) and shapes them for the Coordinator (reqs 84, 85)
import ExtraHoursRequest from './extra-hours.model.js';
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '../../core/errors/AppError.js';
import { escapeRegex } from '../../core/utils/escapeRegex.js';
import { findStudents, findStudentByStudentId } from '../users/users.service.js';
import { getCoursesByIds } from '../courses/courses.service.js';
import { getCourseOutcomes, findCurriculum } from '../academic-records/academic-records.service.js';
import { calcAllowance, isGraduatingWithinYear } from '../advising/advising.rules.js';
import {
  calcItemizedCost, evaluateEligibility, totalRequestedHours, findCourseProblems, isRepeatedCourse,
} from './extra-hours.rules.js';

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

// --- Req 83: an Advisor requests extra credit hours for an advising student ---------------------

// The advising student, who must be active and assigned to this Advisor
async function findOwnAdvisingStudent(studentId, advisorId) {
  const student = await findStudentByStudentId(studentId);
  if (!student || student.studentType !== 'advising' || !student.isActive) {
    throw new NotFoundError('Advising student not found');
  }
  if (String(student.advisorId?._id ?? student.advisorId) !== String(advisorId)) {
    throw new ForbiddenError('You can only request extra hours for your own advising students');
  }
  return student;
}

// advisor = the logged-in user { id, name, email, role }
// body = { studentId: '58-1001', courses: [courseId, ...], requestedHours }
export async function createRequest(advisor, { studentId, courses: courseIds, requestedHours }) {
  const student = await findOwnAdvisingStudent(studentId, advisor.id);

  // One open request at a time: the Coordinator decides on it (or the Advisor withdraws it) first
  if (await ExtraHoursRequest.exists({ student: student._id, decision: 'Pending' })) {
    throw new ConflictError('This student already has a pending extra-hours request');
  }

  const courses = await getCoursesByIds(courseIds);
  if (courses.length !== courseIds.length) throw new NotFoundError('One or more courses were not found');

  const [outcomes, curriculum] = await Promise.all([
    getCourseOutcomes(student._id),
    findCurriculum(student.major),
  ]);
  const failedCodes = new Set(outcomes.failed.map((attempt) => attempt.courseCode));
  const passedCodes = new Set(outcomes.attemptedCodes.filter((code) => !failedCodes.has(code)));

  const problems = findCourseProblems({
    courses, passedCodes, currentCodes: new Set(outcomes.currentCodes), requestedHours,
  });
  if (problems.length) throw new AppError(400, problems.join('; '));

  const eligibilitySnapshot = {
    academicStanding: student.academicStanding,
    standardAllowance: calcAllowance(student.currentSemester, student.academicStanding),
    graduatingWithinYear: isGraduatingWithinYear(student.currentSemester, curriculum),
  };
  const eligibility = evaluateEligibility(eligibilitySnapshot, requestedHours);
  if (!eligibility.eligible) {
    const failed = eligibility.checks.filter((check) => !check.passed).map((check) => check.description);
    throw new AppError(400, `The student is not eligible for these extra hours: ${failed.join('; ')}`);
  }

  const staff = { userId: advisor.id, name: advisor.name, email: advisor.email, role: advisor.role };
  const request = await ExtraHoursRequest.create({
    student: student._id,
    requestedBy: advisor.id,
    courses: courses.map((course) => ({
      course: course._id,
      courseCode: course.code,
      courseName: course.name,
      creditHours: course.creditHours,
      isRepeated: isRepeatedCourse(course.code, failedCodes),
    })),
    eligibilitySnapshot,
    statusHistory: [{ status: 'Pending', actor: staff }],
  });

  return getRequest(request._id);
}
