// Unit tests for extra-hours.rules.js: pricing and eligibility (used by reqs 83, 84, 87)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calcItemizedCost, evaluateEligibility, totalRequestedHours } from '../src/modules/extra-hours/extra-hours.rules.js';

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
