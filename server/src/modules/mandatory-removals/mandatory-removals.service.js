// Service: mandatory-course removal requests (reqs 64-69); the only file that uses the model.
// Reads other modules only through their services. It does not import advising.service, which
// imports this file (pending requests in the advising list); the mandatory list comes from the
// pure advising rules instead.
import MandatoryRemovalRequest from './mandatory-removals.model.js';
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '../../core/errors/AppError.js';
import { escapeRegex } from '../../core/utils/escapeRegex.js';
import { startOfCairoDay, startOfNextCairoDay } from '../../core/utils/cairoDate.js';
import { findStudentByStudentId } from '../users/users.service.js';
import { findCurriculum, getCourseOutcomes } from '../academic-records/academic-records.service.js';
import { getCourseByCode } from '../courses/courses.service.js';
// Req 120: the Coordinators hear about a new removal request (Team 2)
import { notifyMandatoryRemovalRequested } from '../staff-notifications/staff-notifications.service.js';
// Team 4 owns drafts; a namespace import, so approval works before their removeCourse exists
import * as schedulesService from '../schedules/schedules.service.js';
import { listMandatoryCandidates } from '../advising/advising.rules.js';
import {
  OPEN_STATUSES,
  canRequestRemoval,
  checkRemovalReason,
  evaluateRemovalReasons,
} from './mandatory-removals.rules.js';

const STUDENT_FIELDS = 'fullName gucEmail studentId major currentSemester';
const DUPLICATE_KEY = 11000;

// An active advising student, or 404 (the same rule as the advising list and details)
async function findAdvisingStudent(studentId) {
  const student = await findStudentByStudentId(studentId);
  if (!student || student.studentType !== 'advising' || !student.isActive) {
    throw new NotFoundError('Advising student not found');
  }
  return student;
}

const person = (snapshot) =>
  snapshot?.userId ? { id: snapshot.userId, fullName: snapshot.name, gucEmail: snapshot.email } : null;

// One row of the Coordinator's list (req 65), the same keys as Team 2's request lists
function toRow(request) {
  const student = request.student;
  return {
    id: request._id,
    student: student?._id
      ? { id: student._id, studentId: student.studentId, fullName: student.fullName, gucEmail: student.gucEmail }
      : { id: request.student, studentId: request.studentId, fullName: null, gucEmail: null },
    courseCode: request.courseCode,
    courseName: request.courseName,
    creditHours: request.creditHours,
    reason: request.reason,
    pairedCourseCode: request.pairedCourseCode ?? null,
    requestedBy: person(request.requestedBy),
    status: request.status,
    submittedAt: request.createdAt,
  };
}

// Everything req 68 shows: the row, the student's programme, the Advisor's explanation and the decision
function toDetails(request) {
  const row = toRow(request);
  return {
    ...row,
    student: { ...row.student, major: request.student?.major ?? null, currentSemester: request.student?.currentSemester ?? null },
    details: request.details,
    responseNote: request.responseNote ?? null,
    decidedBy: person(request.decidedBy),
    decidedAt: request.decidedAt ?? null,
    updatedAt: request.updatedAt,
  };
}

// --- Req 64: which reasons apply, before the Advisor sends the request -------------------------

// Each removal reason for one of the student's mandatory courses, marked applicable or not (with
// why), so the request form can show it before anything is sent
export async function getRemovalReasons(studentId, courseCode) {
  const student = await findAdvisingStudent(studentId);
  const [outcomes, curriculum] = await Promise.all([getCourseOutcomes(student._id), findCurriculum(student.major)]);
  const candidates = listMandatoryCandidates({ ...outcomes, curriculum, currentSemester: student.currentSemester });
  const course = candidates.find((candidate) => candidate.courseCode === courseCode);
  if (!course) throw new AppError(400, `${courseCode} is not one of this student's mandatory courses`);

  const passed = new Set(outcomes.passedCodes);
  return evaluateRemovalReasons({
    course,
    failedCount: outcomes.failed.length,
    completedHours: outcomes.completedHours,
    remainingCourses: curriculum.filter((c) => !passed.has(c.code)),
  });
}

// --- Req 64: an Advisor requests the removal of a mandatory course ------------------------------

export async function createRemovalRequest(user, { studentId, courseCode, reason, pairedCourseCode, details }) {
  const student = await findAdvisingStudent(studentId);
  if (!canRequestRemoval(user, student)) {
    throw new ForbiddenError("Only the student's assigned advisor can request the removal of a mandatory course");
  }

  const [outcomes, curriculum] = await Promise.all([getCourseOutcomes(student._id), findCurriculum(student.major)]);
  const candidates = listMandatoryCandidates({ ...outcomes, curriculum, currentSemester: student.currentSemester });
  const course = candidates.find((candidate) => candidate.courseCode === courseCode);
  if (!course) throw new AppError(400, `${courseCode} is not one of this student's mandatory courses`);

  const open = await MandatoryRemovalRequest.findOne({
    student: student._id,
    courseCode,
    status: { $in: OPEN_STATUSES },
  }).lean();
  if (open) {
    throw new ConflictError(
      open.status === 'Pending'
        ? `${courseCode} already has a pending removal request`
        : `${courseCode} has already been approved for removal`
    );
  }

  const passed = new Set(outcomes.passedCodes);
  const problem = checkRemovalReason({
    reason,
    course,
    failedCount: outcomes.failed.length,
    completedHours: outcomes.completedHours,
    pairedCourseCode,
    pairedCourse: curriculum.find((c) => c.code === pairedCourseCode && !passed.has(c.code)) ?? null,
  });
  if (problem) throw new AppError(400, problem);

  const catalogueCourse = await getCourseByCode(courseCode);
  let request;
  try {
    request = await MandatoryRemovalRequest.create({
      student: student._id,
      studentId: student.studentId,
      course: catalogueCourse._id,
      courseCode: course.courseCode,
      courseName: course.courseName,
      creditHours: course.creditHours,
      reason,
      pairedCourseCode: reason === 'restricted_pair' ? pairedCourseCode : undefined,
      details,
      requestedBy: { userId: user.id, name: user.name, email: user.email, role: user.role },
    });
  } catch (err) {
    // Another request for the same course was saved between the check above and this one
    if (err.code === DUPLICATE_KEY) throw new ConflictError(`${courseCode} already has a pending removal request`);
    throw err;
  }
  // Req 120: the Coordinators are told a request waits for their decision (a failure is only logged)
  await notifyMandatoryRemovalRequested({ studentId: student._id, courseCode: course.courseCode });
  return getRemovalRequest(request._id);
}

// The requests for one student, newest first, with the explanation and decision, for the
// Mandatory candidates tab. canRequest tells the page whether the logged-in user may file a new one.
export async function listStudentRemovalRequests(user, studentId) {
  const student = await findAdvisingStudent(studentId);
  const requests = await MandatoryRemovalRequest.find({ student: student._id })
    .sort({ createdAt: -1, _id: -1 })
    .populate('student', STUDENT_FIELDS)
    .lean();
  return { removalRequests: requests.map(toDetails), canRequest: canRequestRemoval(user, student) };
}

// --- Reqs 65-67: the Coordinator's list, search and filters -------------------------------------

// Every match at once, newest first; the client pages the table (like the advising list).
// The validated query does not reach the service in Express 5, so values are read as strings.
export async function listRemovalRequests({ search, advisor, status, from, to } = {}) {
  const filter = {};
  if (status) filter.status = status;
  if (advisor) filter['requestedBy.userId'] = advisor;
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = startOfCairoDay(from);
    if (to) filter.createdAt.$lt = startOfNextCairoDay(to);
  }
  const text = typeof search === 'string' ? search.trim() : '';
  if (text) {
    const pattern = new RegExp(escapeRegex(text), 'i');
    filter.$or = [
      { studentId: pattern },
      { courseCode: pattern },
      { 'requestedBy.name': pattern },
      { 'requestedBy.email': pattern },
    ];
  }

  const requests = await MandatoryRemovalRequest.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .populate('student', STUDENT_FIELDS)
    .lean();
  return requests.map(toRow);
}

// --- Req 68: one request's details --------------------------------------------------------------

export async function getRemovalRequest(id) {
  const request = await MandatoryRemovalRequest.findById(id).populate('student', STUDENT_FIELDS).lean();
  if (!request) throw new NotFoundError('Removal request not found');
  return toDetails(request);
}

// --- Req 69: the Coordinator approves or rejects ------------------------------------------------

// Approval takes the course off the mandatory list (getApprovedRemovalCodes) and out of the
// student's unprocessed draft; rejection leaves it mandatory. A request is decided once: the
// update only matches a Pending request, so two Coordinators cannot both decide it.
export async function decideRemovalRequest(user, id, { decision, responseNote }) {
  const decided = await MandatoryRemovalRequest.findOneAndUpdate(
    { _id: id, status: 'Pending' },
    {
      $set: {
        status: decision,
        responseNote,
        decidedBy: { userId: user.id, name: user.name, email: user.email, role: user.role },
        decidedAt: new Date(),
      },
    },
    { returnDocument: 'after' }
  ).lean();

  if (!decided) {
    const existing = await MandatoryRemovalRequest.findById(id).lean();
    if (!existing) throw new NotFoundError('Removal request not found');
    throw new ConflictError(`This request has already been ${existing.status.toLowerCase()}`);
  }

  if (decision === 'Approved') {
    try {
      await removeFromDraft(decided);
    } catch (err) {
      // The draft could not be changed: the request goes back to Pending so it can be decided again
      await MandatoryRemovalRequest.updateOne(
        { _id: id, status: decision },
        { $set: { status: 'Pending' }, $unset: { responseNote: 1, decidedBy: 1, decidedAt: 1 } }
      );
      throw err;
    }
  }
  return getRemovalRequest(id);
}

// Team 4's schedules.service removes the course from the student's unprocessed draft (Shared
// Contracts: Team 5 changes drafts only through that service). Until Team 4 adds
// removeCourse(studentObjectId, courseCode) there is no draft to change, so this step is skipped.
async function removeFromDraft(request) {
  if (typeof schedulesService.removeCourse !== 'function') return;
  await schedulesService.removeCourse(request.student, request.courseCode);
}

// --- For other modules --------------------------------------------------------------------------

// Courses the Coordinator approved for removal: no longer mandatory for the student (req 69)
export async function getApprovedRemovalCodes(studentObjectId) {
  return MandatoryRemovalRequest.distinct('courseCode', { student: studentObjectId, status: 'Approved' });
}

// The students (database ids, as strings) who have a pending removal request (advising list, req 52)
export async function findStudentsWithPendingRemoval(studentObjectIds) {
  const ids = await MandatoryRemovalRequest.distinct('student', {
    student: { $in: studentObjectIds },
    status: 'Pending',
  });
  return new Set(ids.map(String));
}
