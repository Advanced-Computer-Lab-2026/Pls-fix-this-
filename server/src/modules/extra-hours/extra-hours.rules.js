// Rules: pure extra-hours calculations. Plain input in, answer out; no database, no HTTP.

// Request statuses owned by Team 2 (Shared Contracts: extraHoursRequests status machine)
export const DECISIONS = ['Pending', 'Approved', 'Rejected', 'Withdrawn', 'Cancelled'];
// Settlement values written by Team 1. Options use the same spelling as financialRecord.model.js.
export const SETTLEMENT_OPTIONS = ['pay_now', 'next_installment'];
// Statuses match financialRecord.model.js, plus 'failed' (as in payment.model.js) for req 95
export const SETTLEMENT_STATUSES = [
  'awaiting_payment_choice',
  'paid',
  'deferred',
  'failed',
  'refunded',
  'deferred_cancelled',
];

export const MAX_TOTAL_HOURS = 34;
// Extra hours a student who is NOT graduating within one year may add above the allowance
export const MAX_EXTRA_NOT_GRADUATING = 3;
// EGP per credit hour
export const PRICE_REPEATED = 1000;
export const PRICE_NEW = 800;

export const pricePerHour = (isRepeated) => (isRepeated ? PRICE_REPEATED : PRICE_NEW);

export const totalRequestedHours = (courses) =>
  courses.reduce((sum, course) => sum + course.creditHours, 0);

// Req 83: what is wrong with the chosen courses, as messages ([] when nothing is).
// courses: [{ code, creditHours, deletedAt }]; passedCodes / currentCodes: Sets of course codes.
export function findCourseProblems({ courses, passedCodes, currentCodes, requestedHours }) {
  const problems = [];
  for (const course of courses) {
    if (course.deletedAt) problems.push(`${course.code} has been removed from the catalogue`);
    else if (passedCodes.has(course.code)) problems.push(`${course.code} is already passed`);
    else if (currentCodes.has(course.code)) problems.push(`${course.code} is already in the current schedule`);
  }
  const courseHours = courses.reduce((sum, course) => sum + course.creditHours, 0);
  if (requestedHours !== courseHours) {
    problems.push(`requestedHours (${requestedHours}) must equal the credit hours of the chosen courses (${courseHours})`);
  }
  return problems;
}

// A repeated course is one the student has failed and not passed since
export const isRepeatedCourse = (code, failedCodes) => failedCodes.has(code);

// Req 83: extra hours are for courses the term actually runs. One message per chosen course with no
// published offering in the term (removed courses already have their own message).
// courses: [{ code, deletedAt }]; offeredCodes: Set of the codes published in the term
export function findOfferingProblems({ courses, offeredCodes, termName }) {
  return courses
    .filter((course) => !course.deletedAt && !offeredCodes.has(course.code))
    .map((course) => `${course.code} has no published offering in ${termName}`);
}

// Req 83: the student's mandatory courses (Team 5's candidates, req 61: failed, absent from the exam,
// or an earlier semester's core course never taken) that the term publishes, so the Advisor can ask
// for them with extra hours. A course attempted before is repeated (EGP 1,000/h, the same rule as
// isRepeatedCourse); one never taken is new (EGP 800/h).
// candidates: [{ courseCode, courseName, creditHours, reason, lastAttempt? }]; offeredCodes: Set
export function listMandatoryOptions({ candidates, offeredCodes }) {
  return candidates
    .filter((course) => offeredCodes.has(course.courseCode))
    .map((course) => {
      const isRepeated = Boolean(course.lastAttempt);
      return {
        courseCode: course.courseCode,
        courseName: course.courseName,
        creditHours: course.creditHours,
        reason: course.reason,
        isRepeated,
        pricePerHour: pricePerHour(isRepeated),
      };
    });
}

// One line per course plus the total, in EGP
export function calcItemizedCost(courses) {
  const items = courses.map((course) => {
    const price = pricePerHour(course.isRepeated);
    return {
      courseCode: course.courseCode,
      creditHours: course.creditHours,
      isRepeated: course.isRepeated,
      pricePerHour: price,
      subtotal: price * course.creditHours,
    };
  });
  const total = items.reduce((sum, item) => sum + item.subtotal, 0);
  return { currency: 'EGP', items, total };
}

// The eligibility rules of req 83, as a list of named checks the Coordinator can read
export function evaluateEligibility(snapshot, requestedHours) {
  // bachelorSemester (Team 5, req 60): the courses taken with the bachelor project are extra hours,
  // so the 3-hour cap does not apply; the 34-hour maximum still does
  const { academicStanding, standardAllowance, graduatingWithinYear, bachelorSemester = false } = snapshot;
  const totalHours = standardAllowance + requestedHours;

  const checks = [
    {
      rule: 'notOnProbation',
      description: 'Probation students cannot receive extra hours',
      passed: academicStanding !== 'probation',
    },
    {
      rule: 'withinMaxTotal',
      description: `Total hours may not exceed ${MAX_TOTAL_HOURS}`,
      passed: totalHours <= MAX_TOTAL_HOURS,
    },
    {
      rule: 'withinExtraCap',
      description: bachelorSemester
        ? `Bachelor semester: the courses taken with the project are extra hours, up to the ${MAX_TOTAL_HOURS}-hour maximum`
        : graduatingWithinYear
          ? `Graduating within one year: may add hours up to the ${MAX_TOTAL_HOURS}-hour maximum`
          : `Not graduating within one year: at most ${MAX_EXTRA_NOT_GRADUATING} hours above the allowance`,
      passed: bachelorSemester || graduatingWithinYear || requestedHours <= MAX_EXTRA_NOT_GRADUATING,
    },
  ];

  return {
    academicStanding,
    standardAllowance,
    graduatingWithinYear,
    requestedHours,
    totalHours,
    eligible: checks.every((check) => check.passed),
    checks,
  };
}

// Req 87: the decisions a Coordinator can make
export const COORDINATOR_DECISIONS = ['Approved', 'Rejected'];

// Req 87: the notification the student receives about the Coordinator's decision
export function buildDecisionNotification(decision, requestedHours, note) {
  if (decision === 'Approved') {
    return {
      title: 'Extra-hours request approved',
      message: `Your request for ${requestedHours} extra credit hours was approved. Choose how to pay to activate the hours. Note: ${note}`,
    };
  }
  return {
    title: 'Extra-hours request rejected',
    message: `Your request for ${requestedHours} extra credit hours was rejected. Note: ${note}`,
  };
}

// Req 86: "none" in a settlement filter finds requests where it is not set yet
// (e.g. settlementOption=none: the student has not chosen how to pay)
export const NOT_SET = 'none';

// Req 86: the database filter for the chosen filters; each one is optional and they combine with AND
export function buildRequestFilter({ termId, advisor, decision, settlementOption, settlementStatus } = {}) {
  const filter = {};
  const orNull = (value) => (value === NOT_SET ? null : value);
  if (termId) filter.term = termId;
  if (advisor) filter.requestedBy = advisor;
  if (decision) filter.decision = decision;
  if (settlementOption) filter.settlementOption = orNull(settlementOption);
  if (settlementStatus) filter.settlementStatus = orNull(settlementStatus);
  return filter;
}

// --- Req 95: status and decision history ---------------------------------------------------------

// Readable names of every stored status (decisions and Team 1's settlement statuses)
export const STATUS_LABELS = {
  Pending: 'Pending',
  Approved: 'Approved',
  Rejected: 'Rejected',
  Withdrawn: 'Withdrawn',
  Cancelled: 'Cancelled',
  awaiting_payment_choice: 'Awaiting Payment Choice',
  paid: 'Paid',
  deferred: 'Deferred to Next Installment',
  failed: 'Failed',
  refunded: 'Refunded',
  deferred_cancelled: 'Cancelled',
};
export const statusLabel = (status) => STATUS_LABELS[status] ?? status;

// Where the request stands now: the settlement status once there is one, otherwise the decision
export const currentStatus = (request) => statusLabel(request.settlementStatus ?? request.decision);

// Who may see a request's history: any Coordinator, the student it is for, and an Advisor who
// submitted it or is the student's current advisor. studentAdvisorId is the student's advisor now.
export function canViewRequest(user, request, studentAdvisorId) {
  const id = String(user.id);
  if (user.role === 'coordinator') return true;
  if (user.role === 'student') return String(request.student) === id;
  if (user.role === 'advisor') return String(request.requestedBy) === id || String(studentAdvisorId) === id;
  return false;
}

// --- Req 96: withdrawal ------------------------------------------------------------------------------

// The Advisor who submitted the request, or the student's current advisor, may withdraw it
export const canWithdrawRequest = (advisorId, request, studentAdvisorId) =>
  String(request.requestedBy) === String(advisorId) || String(studentAdvisorId) === String(advisorId);

// Why a request cannot be withdrawn, or null when it can (only before the Coordinator decides)
export function withdrawRefusal(decision) {
  if (decision === 'Pending') return null;
  if (decision === 'Approved') {
    return 'An approved request cannot be withdrawn; use the cancellation or refund flow instead';
  }
  return `This request is already ${decision.toLowerCase()} and cannot be withdrawn`;
}

// --- Extra hours in a term (used by other teams, e.g. schedule validation, req 79) -----------------

// Settlement statuses that undo an approval, so its hours no longer count
export const VOIDED_SETTLEMENT_STATUSES = ['refunded', 'deferred_cancelled'];

// Approved requests of one student in one term, whether or not they are paid yet
export const approvedInTermFilter = (student, term) => ({
  student,
  term,
  decision: 'Approved',
  settlementStatus: { $nin: VOIDED_SETTLEMENT_STATUSES },
});

// Settlement statuses whose hours are activated: paid now (req 91, after a successful payment) or
// added to the next installment (req 92, which activates the hours immediately)
export const ACTIVE_SETTLEMENT_STATUSES = ['paid', 'deferred'];

// Approved requests of one student in one term whose hours are activated
export const activeInTermFilter = (student, term) => ({
  student,
  term,
  decision: 'Approved',
  settlementStatus: { $in: ACTIVE_SETTLEMENT_STATUSES },
});

// Total credit hours of several requests ([] gives 0)
export const sumRequestedHours = (requests) =>
  requests.reduce((sum, request) => sum + totalRequestedHours(request.courses), 0);

// --- Req 83: can extra hours be requested at all, and how many (shown before the Advisor picks) ---

// The most extra hours the student may get above the allowance (0 when none).
//   snapshot: { academicStanding, standardAllowance, graduatingWithinYear, bachelorSemester }
export function maxExtraHours({ academicStanding, standardAllowance, graduatingWithinYear, bachelorSemester = false }) {
  if (academicStanding === 'probation' || standardAllowance == null) return 0;
  const upToMax = Math.max(0, MAX_TOTAL_HOURS - standardAllowance);
  return bachelorSemester || graduatingWithinYear ? upToMax : Math.min(MAX_EXTRA_NOT_GRADUATING, upToMax);
}

// Why no extra hours can be requested for this student in this term: [{ rule, title, message }],
// [] when a request can be made. Each message says what the Advisor can do about it.
//   facts: { termName, termPhase, hasPending, academicStanding, standardAllowance, currentSemester }
export function requestBlockers({ termName, termPhase, hasPending, academicStanding, standardAllowance, currentSemester }) {
  const blockers = [];
  if (termPhase === 'ended') {
    blockers.push({
      rule: 'termEnded',
      title: `${termName} has ended`,
      message: 'Extra hours can only be requested for a current or upcoming term. Choose another term.',
    });
  }
  if (hasPending) {
    blockers.push({
      rule: 'pendingRequest',
      title: 'A request is already waiting for the Coordinator',
      message: 'A student can have one pending extra-hours request at a time. Wait for the decision, or withdraw that request first.',
    });
  }
  if (academicStanding === 'probation') {
    blockers.push({
      rule: 'notOnProbation',
      title: 'The student is on academic probation',
      message: 'Students on probation cannot receive extra hours. They can be requested again once the student is back in good standing.',
    });
  }
  if (standardAllowance == null) {
    blockers.push({
      rule: 'noAllowance',
      title: `Semester ${currentSemester} has no credit-hour allowance`,
      message: 'First-year students (semesters 1 and 2) have no allowance, so there is nothing to add extra hours to.',
    });
  } else if (academicStanding !== 'probation' && standardAllowance >= MAX_TOTAL_HOURS) {
    blockers.push({
      rule: 'withinMaxTotal',
      title: `The allowance is already ${standardAllowance} hours`,
      message: `A student may not take more than ${MAX_TOTAL_HOURS} hours in a term, so no extra hours are left to request.`,
    });
  }
  return blockers;
}
