// Service: creates extra-hours requests (req 83), lists them for the Coordinator (reqs 84-86),
// records the Coordinator's decision (req 87), shows the status history (req 95) and
// lets the Advisor withdraw a pending request (req 96). Other teams read a student's extra hours
// in a term through getApprovedExtraHours and getActiveExtraHours (e.g. schedule validation, req 79).
import ExtraHoursRequest from './extra-hours.model.js';
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '../../core/errors/AppError.js';
import { escapeRegex } from '../../core/utils/escapeRegex.js';
import { findStudents, findStudentByStudentId, findUserById, findAdvisingAdvisors } from '../users/users.service.js';
import { notifyStudent } from '../notifications/notifications.service.js';
import { notifyExtraHoursRequested } from '../staff-notifications/staff-notifications.service.js';
import { getCoursesByIds } from '../courses/courses.service.js';
import { getCourseOutcomes, findCurriculum } from '../academic-records/academic-records.service.js';
import { calcAllowance, isGraduatingWithinYear, bachelorLimitProblems } from '../advising/advising.rules.js';
import { getBachelorSemester, getMandatoryCandidates } from '../advising/advising.service.js';
import { findOfferings } from '../courseOfferings/courseOfferings.service.js';
import { getTermById } from '../academicTerms/academicTerms.service.js';
import { getTermPhase } from '../academicTerms/academicTerms.rules.js';
import {
  calcItemizedCost, evaluateEligibility, totalRequestedHours, findCourseProblems, isRepeatedCourse,
  findOfferingProblems, listMandatoryOptions, maxExtraHours, requestBlockers, MAX_TOTAL_HOURS,
  buildDecisionNotification, buildRequestFilter, DECISIONS, SETTLEMENT_OPTIONS, SETTLEMENT_STATUSES, NOT_SET,
  statusLabel, currentStatus, canViewRequest, canWithdrawRequest, withdrawRefusal,
  approvedInTermFilter, activeInTermFilter, sumRequestedHours,
} from './extra-hours.rules.js';

const DEFAULT_PAGE_SIZE = 20;
const PERSON_FIELDS = 'fullName gucEmail studentId';
const TERM_FIELDS = 'academicYear season';

const person = (user) =>
  user ? { id: user._id, fullName: user.fullName, gucEmail: user.gucEmail } : null;

// The populated term as { id, name }, e.g. { id, name: 'Winter 2026/2027' }
const termOf = (term) =>
  term?._id ? { id: term._id, name: `${term.season} ${term.academicYear}` } : null;

// Everything req 84 asks each request to show
function toRow(request) {
  const requestedHours = totalRequestedHours(request.courses);
  return {
    id: request._id,
    student: request.student
      ? { ...person(request.student), studentId: request.student.studentId }
      : null,
    requestedBy: person(request.requestedBy),
    term: termOf(request.term),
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
      .populate('term', TERM_FIELDS)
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
    .populate('term', TERM_FIELDS)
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
// bachelor: Team 5's getBachelorSemester(...) for the term, or null (req 60)
function buildEligibilitySnapshot(student, curriculum, bachelor = null) {
  // Team 5, req 60: in the bachelor semester the allowance is the project's hours
  const standardAllowance = bachelor ? bachelor.allowedHours : calcAllowance(student.currentSemester, student.academicStanding);
  // Team 5 gives no allowance in the first year (semesters 1 and 2)
  if (standardAllowance == null) {
    throw new AppError(400, `Semester ${student.currentSemester} students have no credit-hour allowance, so extra hours cannot be requested`);
  }
  return {
    academicStanding: student.academicStanding,
    standardAllowance,
    graduatingWithinYear: isGraduatingWithinYear(student.currentSemester, curriculum),
    bachelorSemester: Boolean(bachelor),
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

// The codes of the courses with a published offering in the term (Team 3's offerings)
async function publishedCodesInTerm(termId) {
  const offerings = await findOfferings({ termId, status: 'published' });
  return new Set(offerings.map((offering) => offering.course?.code).filter(Boolean));
}

// Req 83: the student's mandatory courses (failed, absent, or never taken from an earlier semester)
// the Advisor can ask for with extra hours in a term. The other courses come from Team 3's
// eligible-courses list (req 70), which leaves these out.
// advisor = the logged-in user; query = { studentId, termId }
export async function listMandatoryCourses(advisor, { studentId, termId }) {
  const student = await findOwnAdvisingStudent(studentId, advisor.id);
  const term = await getTermById(termId);
  const [candidates, offeredCodes] = await Promise.all([
    getMandatoryCandidates(student.studentId),
    publishedCodesInTerm(term._id),
  ]);
  return listMandatoryOptions({ candidates, offeredCodes });
}

// Req 83, before the Advisor picks courses: can extra hours be requested for this student in this
// term, how many, and if not, why (each reason says what to do). Same checks as createRequest.
// advisor = the logged-in user; query = { studentId, termId }
export async function getRequestEligibility(advisor, { studentId, termId }) {
  const student = await findOwnAdvisingStudent(studentId, advisor.id);
  const term = await getTermById(termId);
  const [curriculum, hasPending, bachelor] = await Promise.all([
    findCurriculum(student.major),
    ExtraHoursRequest.exists({ student: student._id, decision: 'Pending' }),
    getBachelorSemester(student, term._id, advisor),
  ]);

  const snapshot = {
    academicStanding: student.academicStanding,
    standardAllowance: bachelor ? bachelor.allowedHours : calcAllowance(student.currentSemester, student.academicStanding),
    graduatingWithinYear: isGraduatingWithinYear(student.currentSemester, curriculum),
    bachelorSemester: Boolean(bachelor),
  };
  const termPhase = getTermPhase(term);
  const blockers = requestBlockers({
    termName: term.name, termPhase, hasPending: Boolean(hasPending), currentSemester: student.currentSemester, ...snapshot,
  });

  return {
    student: {
      studentId: student.studentId,
      fullName: student.fullName,
      major: student.major,
      currentSemester: student.currentSemester,
      academicStanding: student.academicStanding,
    },
    term: { id: term._id, name: term.name, phase: termPhase },
    ...snapshot,
    maxExtraHours: maxExtraHours(snapshot),
    maxTotalHours: MAX_TOTAL_HOURS,
    canRequest: blockers.length === 0,
    blockers,
  };
}

// The courses of a student's pending or approved requests in a term ({ courseCode, courseType }):
// what is already taken with the bachelor project. A refunded or cancelled one no longer counts.
async function coursesInOpenRequests(studentId, termId) {
  const requests = await ExtraHoursRequest.find({
    student: studentId,
    term: termId,
    decision: { $in: ['Pending', 'Approved'] },
    settlementStatus: { $nin: ['refunded', 'deferred_cancelled'] },
  })
    .select('courses')
    .lean();
  const ids = requests.flatMap((request) => request.courses.map((course) => course.course));
  if (!ids.length) return [];
  const found = await getCoursesByIds(ids);
  return found.map((course) => ({ courseCode: course.code, courseType: course.courseType }));
}

// advisor = the logged-in user { id, name, email, role }
// body = { studentId: '58-1001', termId, courses: [courseId, ...], requestedHours }
export async function createRequest(advisor, { studentId, termId, courses: courseIds, requestedHours }) {
  const student = await findOwnAdvisingStudent(studentId, advisor.id);

  const term = await getTermById(termId);
  if (getTermPhase(term) === 'ended') {
    throw new AppError(400, `${term.name} has ended; extra hours can only be requested for a current or upcoming term`);
  }

  // One open request at a time: the Coordinator decides on it (or the Advisor withdraws it) first
  if (await ExtraHoursRequest.exists({ student: student._id, decision: 'Pending' })) {
    throw new ConflictError('This student already has a pending extra-hours request');
  }

  const courses = await getCoursesByIds(courseIds);
  if (courses.length !== courseIds.length) throw new NotFoundError('One or more courses were not found');

  const [outcomes, curriculum, offeredCodes] = await Promise.all([
    getCourseOutcomes(student._id),
    findCurriculum(student.major),
    publishedCodesInTerm(term._id),
  ]);
  const failedCodes = new Set(outcomes.failed.map((attempt) => attempt.courseCode));
  const passedCodes = new Set(outcomes.attemptedCodes.filter((code) => !failedCodes.has(code)));

  // Team 5, req 60: in the student's bachelor semester the courses taken with the project are
  // extra hours: at most 2 core courses and 2 humanities
  // extra hours: at most 2 core courses and 2 humanities over the whole semester, so the courses
  // already in the draft and in this term's pending or approved requests count too
  const bachelor = await getBachelorSemester(student, term._id, advisor);
  const taken = bachelor ? [...bachelor.courses, ...(await coursesInOpenRequests(student._id, term._id))] : [];
  const problems = [
    ...findCourseProblems({ courses, passedCodes, currentCodes: new Set(outcomes.currentCodes), requestedHours }),
    ...findOfferingProblems({ courses, offeredCodes, termName: term.name }),
    ...(bachelor ? bachelorLimitProblems({ taken, adding: courses.map((c) => ({ courseCode: c.code, courseType: c.courseType })) }) : []),
  ];
  if (problems.length) throw new AppError(400, problems.join('; '));

  const eligibilitySnapshot = buildEligibilitySnapshot(student, curriculum, bachelor);
  assertEligible(eligibilitySnapshot, requestedHours, 400);

  const staff = { userId: advisor.id, name: advisor.name, email: advisor.email, role: advisor.role };
  const request = await ExtraHoursRequest.create({
    student: student._id,
    requestedBy: advisor.id,
    term: term._id,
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
    // Team 5, req 60: still the student's bachelor semester? Then the same rule as when it was sent
    const [curriculum, bachelor] = await Promise.all([
      findCurriculum(student.major),
      getBachelorSemester(student, request.term, coordinator),
    ]);
    const snapshot = buildEligibilitySnapshot(student, curriculum, bachelor);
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

  // Tell the student (req 117); a failed notification is only logged, so it cannot undo the decision
  await notifyStudent(request.student, 'extra_hours_decision', buildDecisionNotification(decision, requestedHours, note));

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

// --- Req 95: status and decision history (student, Advisor, Coordinator) ------------------------

// The request plus its student's current advisor id (an Advisor may see the requests of their students)
async function loadWithStudent(id) {
  const request = await ExtraHoursRequest.findById(id)
    .populate('student', PERSON_FIELDS + ' advisorId')
    .populate('requestedBy', PERSON_FIELDS)
    .populate('term', TERM_FIELDS)
    .lean();
  if (!request) throw new NotFoundError('Extra-hours request not found');
  return request;
}

const idOf = (value) => value?._id ?? value;

// The history view; staff appear by name and role only (no emails), as students see it too
function toHistory(request) {
  return {
    id: request._id,
    student: request.student
      ? { studentId: request.student.studentId, fullName: request.student.fullName }
      : null,
    requestedBy: request.requestedBy ? { fullName: request.requestedBy.fullName } : null,
    term: termOf(request.term),
    courses: request.courses.map((c) => ({ courseCode: c.courseCode, courseName: c.courseName, creditHours: c.creditHours })),
    requestedHours: totalRequestedHours(request.courses),
    decision: request.decision,
    decisionNote: request.decisionNote ?? null,
    settlementOption: request.settlementOption,
    settlementStatus: request.settlementStatus,
    currentStatus: currentStatus(request),
    submittedAt: request.createdAt,
    // Oldest first: the order things happened in
    history: request.statusHistory.map((entry) => ({
      status: entry.status,
      label: statusLabel(entry.status),
      at: entry.at,
      by: entry.actor ? { fullName: entry.actor.name, role: entry.actor.role } : null,
      note: entry.note ?? null,
    })),
  };
}

// user = the logged-in user { id, role }
export async function getHistory(user, id) {
  const request = await loadWithStudent(id);
  const studentAdvisorId = request.student?.advisorId;
  const plain = { student: idOf(request.student), requestedBy: idOf(request.requestedBy) };
  if (!canViewRequest(user, plain, studentAdvisorId)) {
    throw new ForbiddenError('You are not allowed to view this extra-hours request');
  }
  return toHistory(request);
}

// Req 95: how a student or an Advisor finds their requests (newest first).
// Student: the requests for them. Advisor: the ones they submitted and those of their current students.
export async function listMyRequests(user) {
  let filter;
  if (user.role === 'student') {
    filter = { student: user.id };
  } else {
    const students = await findStudents({ advisorId: user.id });
    filter = { $or: [{ requestedBy: user.id }, { student: { $in: students.map((s) => s._id) } }] };
  }
  const requests = await ExtraHoursRequest.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .populate('student', PERSON_FIELDS)
    .populate('requestedBy', PERSON_FIELDS)
    .populate('term', TERM_FIELDS)
    .lean();
  return requests.map((request) => ({
    id: request._id,
    student: request.student ? { studentId: request.student.studentId, fullName: request.student.fullName } : null,
    requestedBy: request.requestedBy ? { fullName: request.requestedBy.fullName } : null,
    term: termOf(request.term),
    // The UI lists the course codes (and the advisor's tab reads them for every row)
    courses: request.courses.map((c) => ({ courseCode: c.courseCode, courseName: c.courseName, creditHours: c.creditHours })),
    requestedHours: totalRequestedHours(request.courses),
    cost: calcItemizedCost(request.courses), // req 84
    decision: request.decision,
    settlementOption: request.settlementOption,
    settlementStatus: request.settlementStatus,
    currentStatus: currentStatus(request),
    submittedAt: request.createdAt,
  }));
}

// --- Req 96: the Advisor withdraws a request before the Coordinator decides ----------------------

// advisor = the logged-in user { id, name, email, role }
export async function withdrawRequest(advisor, id) {
  const request = await loadWithStudent(id);
  const plain = { requestedBy: idOf(request.requestedBy) };
  if (!canWithdrawRequest(advisor.id, plain, request.student?.advisorId)) {
    throw new ForbiddenError('You can only withdraw requests you submitted or for your own advising students');
  }
  const refusal = withdrawRefusal(request.decision);
  if (refusal) throw new ConflictError(refusal);

  const actor = { userId: advisor.id, name: advisor.name, email: advisor.email, role: advisor.role };
  // Only a request that is still pending changes, so a withdrawal cannot overtake a Coordinator's decision
  const saved = await ExtraHoursRequest.findOneAndUpdate(
    { _id: id, decision: 'Pending' },
    { $set: { decision: 'Withdrawn' }, $push: { statusHistory: { status: 'Withdrawn', at: new Date(), actor } } },
    { new: true }
  );
  if (!saved) throw new ConflictError('This request was decided in the meantime and cannot be withdrawn');

  return toHistory(await loadWithStudent(id));
}

// --- Used by Team 1's payments module (reqs 88, 90-92) ------------------------------------------

// Req 88: a student's rejected requests (newest decision first), shown read-only beside their bills
export async function listRejectedForStudent(studentId) {
  const requests = await ExtraHoursRequest.find({ student: studentId, decision: 'Rejected' })
    .sort({ decidedAt: -1, _id: -1 })
    .populate('term', TERM_FIELDS)
    .lean();
  return requests.map((request) => ({
    id: request._id,
    term: termOf(request.term),
    courses: request.courses.map((c) => ({ courseCode: c.courseCode, courseName: c.courseName, creditHours: c.creditHours })),
    requestedHours: totalRequestedHours(request.courses),
    cost: calcItemizedCost(request.courses),
    decisionNote: request.decisionNote ?? null,
    decidedAt: request.decidedAt ?? null,
    submittedAt: request.createdAt,
  }));
}

// What settling a bill needs to know about its request: whether it is still approved, and its term
// (named on the deferred charge). Null when the request does not exist.
export async function getSettlementContext(id, { session } = {}) {
  const request = await ExtraHoursRequest.findById(id)
    .select('student decision settlementOption settlementStatus term')
    .populate('term', TERM_FIELDS)
    .session(session ?? null)
    .lean();
  if (!request) return null;
  return {
    id: request._id,
    student: request.student,
    decision: request.decision,
    settlementOption: request.settlementOption,
    settlementStatus: request.settlementStatus,
    term: termOf(request.term),
  };
}

// Records one settlement step on an approved request: its option (once chosen), its new settlement
// status and a statusHistory entry (req 95). Null when the request is no longer approved.
//   actor: { userId, name, email, role }
export function recordSettlement(id, { settlementOption, settlementStatus, actor, note }, { session } = {}) {
  const set = { settlementStatus };
  if (settlementOption) set.settlementOption = settlementOption;
  return ExtraHoursRequest.findOneAndUpdate(
    { _id: id, decision: 'Approved' },
    { $set: set, $push: { statusHistory: { status: settlementStatus, at: new Date(), actor, note } } },
    { returnDocument: 'after', session }
  ).lean();
}

// Req 102 (Team 1): a Coordinator or Administrator cancels an approved request whose payment is being
// refunded or whose deferred charge is being cancelled. Both steps go in the history (req 95). Its
// hours stop counting at once: getApprovedExtraHours and getActiveExtraHours only count approved
// requests. Returns the cancelled request (with its courses), or null when it was no longer approved.
//   settlementStatus: 'refunded' or 'deferred_cancelled'; actor: { userId, name, email, role }
export function cancelApprovedRequest(id, { settlementStatus, actor, note }, { session } = {}) {
  const at = new Date();
  return ExtraHoursRequest.findOneAndUpdate(
    { _id: id, decision: 'Approved' },
    {
      $set: { decision: 'Cancelled', settlementStatus },
      $push: {
        statusHistory: {
          $each: [
            { status: 'Cancelled', at, actor, note },
            { status: settlementStatus, at, actor, note },
          ],
        },
      },
    },
    { returnDocument: 'after', session }
  ).lean();
}

// --- Used by other modules: a student's extra hours in one term ---------------------------------
// studentId = the student's user id (_id), termId = the academic term's id. Both return a number.

// Approved extra hours, paid or not yet (refunded or cancelled settlements do not count).
// Schedule validation (req 79): credit-hour limit = allowance + this.
export async function getApprovedExtraHours(studentId, termId) {
  const requests = await ExtraHoursRequest.find(approvedInTermFilter(studentId, termId)).select('courses.creditHours').lean();
  return sumRequestedHours(requests);
}

// Activated extra hours: approved and paid (req 91) or added to the next installment (req 92).
// Team 4's credit hours (reqs 71, 73, 80) use this.
export async function getActiveExtraHours(studentId, termId) {
  const requests = await ExtraHoursRequest.find(activeInTermFilter(studentId, termId)).select('courses.creditHours').lean();
  return sumRequestedHours(requests);
}
