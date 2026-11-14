// Service: creates extra-hours requests (req 83), lists them for the Coordinator (reqs 84-86)
// and records the Coordinator's decision (req 87)
import ExtraHoursRequest from './extra-hours.model.js';
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '../../core/errors/AppError.js';
import { escapeRegex } from '../../core/utils/escapeRegex.js';
import { findStudents, findStudentByStudentId, findUserById, findAdvisingAdvisors } from '../users/users.service.js';
import { notifyUser } from '../notifications/notifications.service.js';
import { notifyExtraHoursRequested } from '../staff-notifications/staff-notifications.service.js';
import { getCoursesByIds } from '../courses/courses.service.js';
import { getCourseOutcomes, findCurriculum } from '../academic-records/academic-records.service.js';
import { calcAllowance, isGraduatingWithinYear } from '../advising/advising.rules.js';
import {
  calcItemizedCost, evaluateEligibility, totalRequestedHours, findCourseProblems, isRepeatedCourse,
  buildDecisionNotification, buildRequestFilter, DECISIONS, SETTLEMENT_OPTIONS, SETTLEMENT_STATUSES, NOT_SET,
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
// Req 86: filtered by advisor, decision, settlementOption and settlementStatus (all combine with AND).
// page and limit are converted here: in Express 5 the validated query does not reach the controller.
export async function listRequests({ studentId, page, limit, ...filters } = {}) {
  const pageNumber = Number(page) || 1;
  const pageSize = Number(limit) || DEFAULT_PAGE_SIZE;
  const term = typeof studentId === 'string' ? studentId.trim() : '';

  const filter = buildRequestFilter(filters);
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

// The student's situation today, the inputs the eligibility checks use (Team 5's rules)
function buildEligibilitySnapshot(student, curriculum) {
  return {
    academicStanding: student.academicStanding,
    standardAllowance: calcAllowance(student.currentSemester, student.academicStanding),
    graduatingWithinYear: isGraduatingWithinYear(student.currentSemester, curriculum),
  };
}

// Throws with the failed rules when the student may not get these extra hours
function assertEligible(snapshot, requestedHours, status) {
  const eligibility = evaluateEligibility(snapshot, requestedHours);
  if (eligibility.eligible) return;
  const failed = eligibility.checks.filter((check) => !check.passed).map((check) => check.description);
  throw new AppError(status, `The student is not eligible for these extra hours: ${failed.join('; ')}`);
}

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

  const eligibilitySnapshot = buildEligibilitySnapshot(student, curriculum);
  assertEligible(eligibilitySnapshot, requestedHours, 400);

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

  // Req 120: the Coordinators are told a request waits for their decision (a failure is only logged)
  await notifyExtraHoursRequested({ studentId: student._id, requestedHours });

  return getRequest(request._id);
}

// --- Req 87: the Coordinator approves or rejects a request -------------------------------------

// coordinator = the logged-in user { id, name, email, role }; body = { decision, note }
export async function decideRequest(coordinator, id, { decision, note }) {
  const request = await ExtraHoursRequest.findById(id).lean();
  if (!request) throw new NotFoundError('Extra-hours request not found');
  if (request.decision !== 'Pending') {
    throw new ConflictError(`This request is already ${request.decision.toLowerCase()}`);
  }

  const requestedHours = totalRequestedHours(request.courses);
  const actor = { userId: coordinator.id, name: coordinator.name, email: coordinator.email, role: coordinator.role };
  const now = new Date();
  const update = {
    decision,
    decisionNote: note,
    decidedBy: actor,
    decidedAt: now,
  };
  const history = [{ status: decision, at: now, actor, note }];

  if (decision === 'Approved') {
    // Approval confirms the eligibility rules against the student's situation today
    // (standing or semester may have changed since the Advisor submitted)
    const student = await findUserById(request.student);
    if (!student) throw new NotFoundError('Student not found');
    const snapshot = buildEligibilitySnapshot(student, await findCurriculum(student.major));
    assertEligible(snapshot, requestedHours, 409);

    // The student now chooses how to pay (Team 1). The hours and courses are NOT activated here.
    update.eligibilitySnapshot = snapshot;
    update.settlementStatus = 'awaiting_payment_choice';
    history.push({ status: 'awaiting_payment_choice', at: now, actor });
  }

  // Only a request that is still pending is changed, so two Coordinators cannot both decide it
  const saved = await ExtraHoursRequest.findOneAndUpdate(
    { _id: id, decision: 'Pending' },
    { $set: update, $push: { statusHistory: { $each: history } } },
    { new: true }
  ).lean();
  if (!saved) throw new ConflictError('This request was decided or withdrawn in the meantime');

  // A failed notification must not undo the decision, so it is only logged
  try {
    await notifyUser(request.student, buildDecisionNotification(decision, requestedHours, note));
  } catch (err) {
    console.error(`Extra-hours decision notification for request ${id} failed: ${err.message}`);
  }

  return getRequest(id);
}

// --- Req 86: the choices of each filter, for the frontend dropdowns -----------------------------

export async function getFilterOptions() {
  const advisors = await findAdvisingAdvisors();
  return {
    advisors: advisors.map((a) => ({ id: a._id, fullName: a.fullName, gucEmail: a.gucEmail })),
    decisions: DECISIONS,
    // NOT_SET ("none") finds requests where nothing is chosen / recorded yet
    settlementOptions: [...SETTLEMENT_OPTIONS, NOT_SET],
    settlementStatuses: [...SETTLEMENT_STATUSES, NOT_SET],
  };
}