// Rules: pure extra-hours calculations. Plain input in, answer out; no database, no HTTP.

// Request statuses owned by Team 2 (Shared Contracts: extraHoursRequests status machine)
export const DECISIONS = ['Pending', 'Approved', 'Rejected', 'Withdrawn', 'Cancelled'];
// Settlement values written by Team 1. Options use the same spelling as financialRecord.model.js.
export const SETTLEMENT_OPTIONS = ['pay_now', 'next_installment'];
// Statuses match financialRecord.model.js, plus 'failed' (as in payment.model.js) for req 95
export const SETTLEMENT_STATUSES = [
  'awaiting_payment_choice',
  'awaiting_payment',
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
  const { academicStanding, standardAllowance, graduatingWithinYear } = snapshot;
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
      description: graduatingWithinYear
        ? `Graduating within one year: may add hours up to the ${MAX_TOTAL_HOURS}-hour maximum`
        : `Not graduating within one year: at most ${MAX_EXTRA_NOT_GRADUATING} hours above the allowance`,
      passed: graduatingWithinYear || requestedHours <= MAX_EXTRA_NOT_GRADUATING,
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
export function buildRequestFilter({ advisor, decision, settlementOption, settlementStatus } = {}) {
  const filter = {};
  const orNull = (value) => (value === NOT_SET ? null : value);
  if (advisor) filter.requestedBy = advisor;
  if (decision) filter.decision = decision;
  if (settlementOption) filter.settlementOption = orNull(settlementOption);
  if (settlementStatus) filter.settlementStatus = orNull(settlementStatus);
  return filter;
}
