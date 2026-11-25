// Service: an Advisor requests an exit exam for an advising student's one remaining failed
// course (req 108), and the Coordinator approves or rejects it with a note (req 109).
// Team 5's graduation-plan submission (req 107) asks hasApprovedExitExam.
import ExitExamRequest from './exit-exams.model.js';
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '../../core/errors/AppError.js';
import { escapeRegex } from '../../core/utils/escapeRegex.js';
import { findStudents, findStudentByStudentId, findUserById } from '../users/users.service.js';
import { getCoursesByIds, getCourseByCode } from '../courses/courses.service.js';
import { getCourseOutcomes } from '../academic-records/academic-records.service.js';
import { notifyUser, notifyStudent } from '../notifications/notifications.service.js';
import { notifyExitExamRequested } from '../staff-notifications/staff-notifications.service.js';
import {
  remainingFailedCourses, exitExamRefusal, exitExamBlockers, buildDecisionNotification, reasonLabel, courseMatch,
} from './exit-exams.rules.js';

const DEFAULT_PAGE_SIZE = 20;
const PERSON_FIELDS = 'fullName gucEmail studentId';

const person = (user) =>
  user ? { id: user._id, fullName: user.fullName, gucEmail: user.gucEmail } : null;
const actorOf = (user) => ({ userId: user.id, name: user.name, email: user.email, role: user.role });

function toResponse(request) {
  return {
    id: request._id,
    student: request.student ? { ...person(request.student), studentId: request.student.studentId } : null,
    requestedBy: person(request.requestedBy),
    course: {
      id: request.course,
      courseCode: request.courseCode,
      courseName: request.courseName ?? null,
      creditHours: request.creditHours ?? null,
      failedGrade: request.failedGrade ?? null,
    },
    reason: request.reason,
    reasonLabel: reasonLabel(request.reason),
    explanation: request.explanation,
    decision: request.decision,
    decisionNote: request.decisionNote ?? null,
    decidedBy: request.decidedBy ?? null,
    decidedAt: request.decidedAt ?? null,
    statusHistory: request.statusHistory,
    submittedAt: request.createdAt,
    updatedAt: request.updatedAt,
  };
}

const populated = (query) =>
  query.populate('student', PERSON_FIELDS).populate('requestedBy', PERSON_FIELDS).lean();

export async function getRequest(id) {
  const request = await populated(ExitExamRequest.findById(id));
  if (!request) throw new NotFoundError('Exit-exam request not found');
  return toResponse(request);
}

// The student's remaining failed courses, from Team 5's academic records
async function loadRemainingFailed(studentObjectId) {
  const { failed, currentCodes } = await getCourseOutcomes(studentObjectId);
  return remainingFailedCourses(failed, currentCodes);
}

// --- Req 108: an Advisor requests an exit exam -------------------------------------------------

// The advising student, who must be active and assigned to this Advisor
async function findOwnAdvisingStudent(studentId, advisorId) {
  const student = await findStudentByStudentId(studentId);
  if (!student || student.studentType !== 'advising' || !student.isActive) {
    throw new NotFoundError('Advising student not found');
  }
  if (String(student.advisorId?._id ?? student.advisorId) !== String(advisorId)) {
    throw new ForbiddenError('You can only request exit exams for your own advising students');
  }
  return student;
}

// Req 108, before the Advisor fills the form in: can an exit exam be requested for this student,
// for which course, and if not, why (each reason says what to do). Same checks as createRequest.
// advisor = the logged-in user; query = { studentId }
export async function getRequestEligibility(advisor, { studentId }) {
  const student = await findOwnAdvisingStudent(studentId, advisor.id);
  const [remaining, hasPending, approved] = await Promise.all([
    loadRemainingFailed(student._id),
    ExitExamRequest.exists({ student: student._id, decision: 'Pending' }),
    ExitExamRequest.find({ student: student._id, decision: 'Approved' }).select('courseCode').lean(),
  ]);
  const blockers = exitExamBlockers({
    remainingFailed: remaining, hasPending: Boolean(hasPending), approvedCodes: approved.map((r) => r.courseCode),
  });

  // The one course the request is for, with its catalogue id (the request names the course by id)
  let course = null;
  if (!blockers.length) {
    const [entry] = remaining;
    const catalogue = await getCourseByCode(entry.courseCode).catch(() => null);
    course = {
      id: catalogue?._id ?? null,
      courseCode: entry.courseCode,
      courseName: entry.courseName ?? catalogue?.name ?? null,
      creditHours: entry.creditHours ?? catalogue?.creditHours ?? null,
      grade: entry.grade,
      lastAttempt: `${entry.season} ${entry.academicYear}`,
    };
  }

  return {
    student: { studentId: student.studentId, fullName: student.fullName, major: student.major, currentSemester: student.currentSemester },
    remainingFailed: remaining.map((entry) => ({ courseCode: entry.courseCode, courseName: entry.courseName ?? null, grade: entry.grade })),
    course,
    canRequest: blockers.length === 0 && Boolean(course?.id),
    blockers: course && !course.id
      ? [{ rule: 'notInCatalogue', title: `${course.courseCode} is not in the course catalogue`, message: 'The exit exam is requested for a catalogue course. Ask the Administrator to restore it first.' }]
      : blockers,
  };
}

// advisor = the logged-in user { id, name, email, role }
// body = { studentId: '58-1001', courseId, reason, explanation }
export async function createRequest(advisor, { studentId, courseId, reason, explanation }) {
  const student = await findOwnAdvisingStudent(studentId, advisor.id);

  const [course] = await getCoursesByIds([courseId]);
  if (!course) throw new NotFoundError('Course not found');

  // One open request at a time: the Coordinator decides on it first
  if (await ExitExamRequest.exists({ student: student._id, decision: 'Pending' })) {
    throw new ConflictError('This student already has a pending exit-exam request');
  }
  if (await ExitExamRequest.exists({ student: student._id, course: course._id, decision: 'Approved' })) {
    throw new ConflictError(`An exit exam for ${course.code} is already approved for this student`);
  }

  const remaining = await loadRemainingFailed(student._id);
  const refusal = exitExamRefusal(remaining, course.code);
  if (refusal) throw new AppError(400, refusal);
  const [failedEntry] = remaining;

  const actor = actorOf(advisor);
  const request = await ExitExamRequest.create({
    student: student._id,
    requestedBy: advisor.id,
    course: course._id,
    courseCode: course.code,
    courseName: course.name,
    creditHours: course.creditHours,
    failedGrade: failedEntry.grade,
    reason,
    explanation,
    statusHistory: [{ status: 'Pending', actor }],
  });

  // Req 120: the Coordinators are told a request waits for their decision (a failure is only logged)
  await notifyExitExamRequested({ studentId: student._id, courseCode: course.code });

  return getRequest(request._id);
}

// --- The Coordinator's list (to find the requests to decide on) ------------------------------

// Newest first; ?studentId= is a partial match on the university ID, ?decision= filters
export async function listRequests({ studentId, decision, page, limit } = {}) {
  const pageNumber = Number(page) || 1;
  const pageSize = Number(limit) || DEFAULT_PAGE_SIZE;
  const term = typeof studentId === 'string' ? studentId.trim() : '';

  const filter = {};
  if (decision) filter.decision = decision;
  if (term) {
    const students = await findStudents({ studentId: new RegExp(escapeRegex(term), 'i') });
    filter.student = { $in: students.map((s) => s._id) };
  }

  const [requests, total] = await Promise.all([
    populated(
      ExitExamRequest.find(filter).sort({ createdAt: -1, _id: -1 }).skip((pageNumber - 1) * pageSize).limit(pageSize)
    ),
    ExitExamRequest.countDocuments(filter),
  ]);

  return {
    rows: requests.map(toResponse),
    pagination: { page: pageNumber, limit: pageSize, total, totalPages: Math.ceil(total / pageSize) },
  };
}

// --- Req 109: the Coordinator approves or rejects a request -------------------------------------

// coordinator = the logged-in user { id, name, email, role }; body = { decision, note }
export async function decideRequest(coordinator, id, { decision, note }) {
  const request = await ExitExamRequest.findById(id).lean();
  if (!request) throw new NotFoundError('Exit-exam request not found');
  if (request.decision !== 'Pending') {
    throw new ConflictError(`This request is already ${request.decision.toLowerCase()}`);
  }

  if (decision === 'Approved') {
    // Approval confirms the rule against the student's record today: the course may have been
    // passed, or another course failed, since the Advisor submitted
    const student = await findUserById(request.student);
    if (!student) throw new NotFoundError('Student not found');
    const refusal = exitExamRefusal(await loadRemainingFailed(student._id), request.courseCode);
    if (refusal) throw new ConflictError(`The exit exam can no longer be approved: ${refusal}`);
  }

  const actor = actorOf(coordinator);
  const now = new Date();
  // Only a request that is still pending changes, so two Coordinators cannot both decide it
  const saved = await ExitExamRequest.findOneAndUpdate(
    { _id: id, decision: 'Pending' },
    {
      $set: { decision, decisionNote: note, decidedBy: actor, decidedAt: now },
      $push: { statusHistory: { status: decision, at: now, actor, note } },
    },
    { new: true }
  ).lean();
  if (!saved) throw new ConflictError('This request was decided in the meantime');

  // The student (req 117) and the requesting Advisor are told; a failed notification must not undo
  // the decision (notifyStudent only logs one)
  const notification = buildDecisionNotification(decision, request.courseCode, note);
  await notifyStudent(request.student, 'exit_exam_decision', notification);
  if (request.requestedBy && String(request.requestedBy) !== String(request.student)) {
    try {
      await notifyUser(request.requestedBy, notification);
    } catch (err) {
      console.error(`Exit-exam decision notification for request ${id} failed: ${err.message}`);
    }
  }

  return getRequest(id);
}

// --- Req 115: the advising student sees the requests submitted for them -------------------------

// What the student sees: the status and the Coordinator's response. Staff appear by name and
// role only (no emails); the Advisor's explanation is shown so the student knows why.
function toStudentView(request) {
  return {
    id: request._id,
    student: request.student?.studentId
      ? { studentId: request.student.studentId, fullName: request.student.fullName }
      : null,
    course: { courseCode: request.courseCode, courseName: request.courseName ?? null, creditHours: request.creditHours ?? null },
    requestedBy: request.requestedBy ? { fullName: request.requestedBy.fullName } : null,
    reason: request.reason,
    reasonLabel: reasonLabel(request.reason),
    explanation: request.explanation,
    status: request.decision,
    coordinatorResponse: request.decision === 'Pending'
      ? null
      : {
        decision: request.decision,
        note: request.decisionNote ?? null,
        decidedBy: request.decidedBy ? { fullName: request.decidedBy.name, role: request.decidedBy.role } : null,
        decidedAt: request.decidedAt ?? null,
      },
    submittedAt: request.createdAt,
    // Oldest first: the order things happened in
    history: request.statusHistory.map((entry) => ({
      status: entry.status,
      at: entry.at,
      by: entry.actor ? { fullName: entry.actor.name, role: entry.actor.role } : null,
      note: entry.note ?? null,
    })),
  };
}

// user = the logged-in user { id, role }; newest first. Student (req 115): the requests for them.
// Advisor (reqs 108-109 in the student's workspace): the requests they submitted and those of their
// current advising students, in the same shape
export async function listMyRequests(user) {
  let filter = { student: user.id };
  if (user.role === 'advisor') {
    const students = await findStudents({ advisorId: user.id });
    filter = { $or: [{ requestedBy: user.id }, { student: { $in: students.map((s) => s._id) } }] };
  }
  const requests = await ExitExamRequest.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .populate('student', 'fullName studentId')
    .populate('requestedBy', 'fullName')
    .lean();
  return requests.map(toStudentView);
}

// --- Used by other modules -------------------------------------------------------------------

// Team 5, graduation-plan submission (req 107): true when the student has an APPROVED exit-exam
// request for the course. studentId = the student's user id (_id); course = the course id or its
// code (e.g. "CSEN 401").
export async function hasApprovedExitExam(studentId, course) {
  if (!studentId || !course) return false;
  return Boolean(await ExitExamRequest.exists({ student: studentId, decision: 'Approved', ...courseMatch(course) }));
}