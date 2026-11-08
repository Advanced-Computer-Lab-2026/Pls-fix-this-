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
