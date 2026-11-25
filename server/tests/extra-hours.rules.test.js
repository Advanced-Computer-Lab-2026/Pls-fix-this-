// Unit tests for extra-hours.rules.js: pricing and eligibility (used by reqs 83, 84, 87)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calcItemizedCost, evaluateEligibility, totalRequestedHours, findCourseProblems, isRepeatedCourse, buildRequestFilter,
  statusLabel, currentStatus, canViewRequest, canWithdrawRequest, withdrawRefusal,
  sumRequestedHours, approvedInTermFilter, activeInTermFilter, findOfferingProblems, listMandatoryOptions,
  maxExtraHours, requestBlockers,
} from '../src/modules/extra-hours/extra-hours.rules.js';
import { calcAllowance, isGraduatingWithinYear } from '../src/modules/advising/advising.rules.js';

const good = { academicStanding: 'good_standing', standardAllowance: 30, graduatingWithinYear: false };
const passed = (result) => Object.fromEntries(result.checks.map((c) => [c.rule, c.passed]));

describe('calcItemizedCost', () => {
  it('charges EGP 1,000 per repeated hour and EGP 800 per new hour', () => {
    const cost = calcItemizedCost([
      { courseCode: 'CSEN 401', creditHours: 4, isRepeated: true },
      { courseCode: 'MATH 203', creditHours: 2, isRepeated: false },
    ]);
    assert.deepEqual(cost, {
      currency: 'EGP',
      items: [
        { courseCode: 'CSEN 401', creditHours: 4, isRepeated: true, pricePerHour: 1000, subtotal: 4000 },
        { courseCode: 'MATH 203', creditHours: 2, isRepeated: false, pricePerHour: 800, subtotal: 1600 },
      ],
      total: 5600,
    });
  });

  it('sums the requested hours', () => {
    assert.equal(totalRequestedHours([{ creditHours: 2 }, { creditHours: 4 }]), 6);
  });
});

describe('evaluateEligibility', () => {
  it('accepts up to 3 extra hours for a student not graduating within a year', () => {
    const result = evaluateEligibility(good, 3);
    assert.equal(result.eligible, true);
    assert.equal(result.totalHours, 33);
  });

  it('rejects a 4th extra hour for a student not graduating within a year', () => {
    const result = evaluateEligibility(good, 4);
    assert.equal(result.eligible, false);
    assert.deepEqual(passed(result), { notOnProbation: true, withinMaxTotal: true, withinExtraCap: false });
  });

  it('lets a graduating student go up to 34 total hours but not above', () => {
    const graduating = { ...good, graduatingWithinYear: true };
    assert.equal(evaluateEligibility(graduating, 4).eligible, true);
    const over = evaluateEligibility(graduating, 5);
    assert.deepEqual(passed(over), { notOnProbation: true, withinMaxTotal: false, withinExtraCap: true });
  });

  it('never allows extra hours on probation', () => {
    const result = evaluateEligibility({ ...good, academicStanding: 'probation', standardAllowance: 23 }, 1);
    assert.equal(result.eligible, false);
    assert.equal(passed(result).notOnProbation, false);
  });
});

describe('findCourseProblems (req 83)', () => {
  const course = (code, creditHours, deletedAt = null) => ({ code, creditHours, deletedAt });
  const base = { passedCodes: new Set(['CSEN 102']), currentCodes: new Set(['MATH 203']) };

  it('accepts new and failed courses whose hours add up to the requested hours', () => {
    assert.deepEqual(findCourseProblems({ ...base, courses: [course('CSEN 401', 2), course('CSEN 501', 1)], requestedHours: 3 }), []);
  });

  it('refuses passed, current and removed courses, and a wrong hours total', () => {
    const problems = findCourseProblems({
      ...base,
      courses: [course('CSEN 102', 2), course('MATH 203', 2), course('DMET 999', 2, new Date())],
      requestedHours: 5,
    });
    assert.deepEqual(problems, [
      'CSEN 102 is already passed',
      'MATH 203 is already in the current schedule',
      'DMET 999 has been removed from the catalogue',
      'requestedHours (5) must equal the credit hours of the chosen courses (6)',
    ]);
  });

  it('marks a failed course as repeated', () => {
    assert.equal(isRepeatedCourse('CSEN 401', new Set(['CSEN 401'])), true);
    assert.equal(isRepeatedCourse('CSEN 501', new Set(['CSEN 401'])), false);
  });
});

describe('Team 5 allowance rules used by req 83', () => {
  it('calcAllowance follows the semester bands and cuts a quarter (rounded up) on probation', () => {
    assert.deepEqual([3, 4, 5, 6, 7, 8, 10].map((s) => calcAllowance(s, 'good_standing')), [34, 34, 30, 30, 28, 24, 24]);
    assert.equal(calcAllowance(1, 'good_standing'), null); // no allowance in the first year
    assert.equal(calcAllowance(5, 'probation'), 23); // ceil(30 x 0.75)
    assert.equal(calcAllowance(3, 'probation'), 26); // ceil(34 x 0.75)
  });

  it('isGraduatingWithinYear is true from the second-to-last curriculum semester on', () => {
    const curriculum = [{ recommendedSemester: 1 }, { recommendedSemester: 10 }, { recommendedSemester: null }];
    assert.equal(isGraduatingWithinYear(8, curriculum), false);
    assert.equal(isGraduatingWithinYear(9, curriculum), true);
    assert.equal(isGraduatingWithinYear(11, curriculum), true);
    assert.equal(isGraduatingWithinYear(9, []), false);
  });
});

describe('buildRequestFilter (req 86)', () => {
  it('turns each chosen filter into a condition and leaves out the rest', () => {
    assert.deepEqual(buildRequestFilter({}), {});
    assert.deepEqual(buildRequestFilter({ advisor: 'a1', decision: 'Approved', settlementOption: 'pay_now', settlementStatus: 'paid' }), {
      requestedBy: 'a1', decision: 'Approved', settlementOption: 'pay_now', settlementStatus: 'paid',
    });
  });

  it('reads "none" as not set yet', () => {
    assert.deepEqual(buildRequestFilter({ settlementOption: 'none', settlementStatus: 'none' }), {
      settlementOption: null, settlementStatus: null,
    });
  });
});
describe('status history helpers (req 95)', () => {
  it('names every status the way the requirement words it', () => {
    assert.equal(statusLabel('awaiting_payment_choice'), 'Awaiting Payment Choice');
    assert.equal(statusLabel('deferred'), 'Deferred to Next Installment');
    assert.equal(statusLabel('deferred_cancelled'), 'Cancelled');
    assert.equal(statusLabel('Approved'), 'Approved');
  });

  it('the current status is the settlement status once there is one, else the decision', () => {
    assert.equal(currentStatus({ decision: 'Pending', settlementStatus: null }), 'Pending');
    assert.equal(currentStatus({ decision: 'Approved', settlementStatus: 'refunded' }), 'Refunded');
  });

  it('lets the student, the submitting or current Advisor, and Coordinators see a request', () => {
    const request = { student: 's1', requestedBy: 'a1' };
    assert.equal(canViewRequest({ id: 'c9', role: 'coordinator' }, request, 'a2'), true);
    assert.equal(canViewRequest({ id: 's1', role: 'student' }, request, 'a2'), true);
    assert.equal(canViewRequest({ id: 's2', role: 'student' }, request, 'a2'), false);
    assert.equal(canViewRequest({ id: 'a1', role: 'advisor' }, request, 'a2'), true);
    assert.equal(canViewRequest({ id: 'a2', role: 'advisor' }, request, 'a2'), true);
    assert.equal(canViewRequest({ id: 'a3', role: 'advisor' }, request, 'a2'), false);
    assert.equal(canViewRequest({ id: 'x', role: 'administrator' }, request, 'a2'), false);
  });
});

describe('withdrawal helpers (req 96)', () => {
  it('only a pending request can be withdrawn', () => {
    assert.equal(withdrawRefusal('Pending'), null);
    assert.match(withdrawRefusal('Approved'), /cancellation or refund/);
    assert.match(withdrawRefusal('Rejected'), /already rejected/);
  });

  it('by the Advisor who submitted it or the student\'s current advisor', () => {
    assert.equal(canWithdrawRequest('a1', { requestedBy: 'a1' }, 'a2'), true);
    assert.equal(canWithdrawRequest('a2', { requestedBy: 'a1' }, 'a2'), true);
    assert.equal(canWithdrawRequest('a3', { requestedBy: 'a1' }, 'a2'), false);
  });
});

describe('extra hours in a term (used by req 79)', () => {
  const request = (...hours) => ({ courses: hours.map((creditHours) => ({ creditHours })) });

  it('sums the hours of several requests', () => {
    assert.equal(sumRequestedHours([request(2, 1), request(3)]), 6);
    assert.equal(sumRequestedHours([]), 0);
  });

  it('counts approved requests unless refunded or cancelled, and paid or deferred ones for active hours', () => {
    assert.deepEqual(approvedInTermFilter('s', 't'), {
      student: 's', term: 't', decision: 'Approved', settlementStatus: { $nin: ['refunded', 'deferred_cancelled'] },
    });
    assert.deepEqual(activeInTermFilter('s', 't'), {
      student: 's', term: 't', decision: 'Approved', settlementStatus: { $in: ['paid', 'deferred'] },
    });
  });

  it('filters the Coordinator list by term', () => {
    assert.deepEqual(buildRequestFilter({ termId: 't', decision: 'Pending' }), { term: 't', decision: 'Pending' });
  });
});

describe('findOfferingProblems (req 83)', () => {
  const offeredCodes = new Set(['CSEN 401']);
  it('names each chosen course the term does not publish', () => {
    const courses = [{ code: 'CSEN 401' }, { code: 'CSEN 1001' }];
    assert.deepEqual(findOfferingProblems({ courses, offeredCodes, termName: 'Winter 2026/2027' }), [
      'CSEN 1001 has no published offering in Winter 2026/2027',
    ]);
  });
  it('leaves removed courses to their own message', () => {
    assert.deepEqual(findOfferingProblems({ courses: [{ code: 'DMET 999', deletedAt: new Date() }], offeredCodes, termName: 'W' }), []);
  });
});

describe('listMandatoryOptions (req 83)', () => {
  const lastAttempt = { academicYear: '2025/2026', season: 'Winter', attempt: 1, grade: 'FF' };
  const candidates = [
    { courseCode: 'CSEN 401', courseName: 'Algorithms', creditHours: 2, reason: 'failed', lastAttempt },
    { courseCode: 'CSEN 402', courseName: 'Networks', creditHours: 3, reason: 'unattended', lastAttempt: { ...lastAttempt, grade: 'FA' } },
    { courseCode: 'MATH 203', courseName: 'Math', creditHours: 1, reason: 'unattended' },
    { courseCode: 'PHYS 101', courseName: 'Physics', creditHours: 4, reason: 'failed', lastAttempt },
  ];
  it('keeps the ones the term publishes; attempted before is repeated, never taken is new', () => {
    const offeredCodes = new Set(['CSEN 401', 'CSEN 402', 'MATH 203']);
    assert.deepEqual(listMandatoryOptions({ candidates, offeredCodes }).map((c) => [c.courseCode, c.isRepeated, c.pricePerHour]), [
      ['CSEN 401', true, 1000],
      ['CSEN 402', true, 1000],
      ['MATH 203', false, 800],
    ]);
  });
});

describe('maxExtraHours and requestBlockers (req 83, before the Advisor picks courses)', () => {
  it('allows 3 hours, or up to 34 in total when graduating or in the bachelor semester, and none on probation', () => {
    assert.equal(maxExtraHours(good), 3);
    assert.equal(maxExtraHours({ ...good, standardAllowance: 33 }), 1);
    assert.equal(maxExtraHours({ ...good, graduatingWithinYear: true, standardAllowance: 28 }), 6);
    assert.equal(maxExtraHours({ ...good, bachelorSemester: true, standardAllowance: 12 }), 22);
    assert.equal(maxExtraHours({ ...good, academicStanding: 'probation' }), 0);
    assert.equal(maxExtraHours({ ...good, standardAllowance: null }), 0);
  });

  const facts = { termName: 'Winter 2026/2027', termPhase: 'upcoming', hasPending: false, academicStanding: 'good_standing', standardAllowance: 30, currentSemester: 5 };
  const rules = (overrides) => requestBlockers({ ...facts, ...overrides }).map((b) => b.rule);

  it('has nothing to say when a request can be made', () => {
    assert.deepEqual(requestBlockers(facts), []);
  });

  it('names every reason a request cannot be made, each with what to do', () => {
    assert.deepEqual(rules({ termPhase: 'ended', hasPending: true, academicStanding: 'probation' }), ['termEnded', 'pendingRequest', 'notOnProbation']);
    assert.deepEqual(rules({ standardAllowance: null, currentSemester: 2 }), ['noAllowance']);
    assert.deepEqual(rules({ standardAllowance: 34 }), ['withinMaxTotal']);
    assert.match(requestBlockers({ ...facts, hasPending: true })[0].message, /withdraw that request first/);
  });
});
