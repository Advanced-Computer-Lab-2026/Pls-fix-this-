// Unit tests for the sandbox gateway's pure rules (no database)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AMOUNT_LIMITS,
  STARTER_CARDS,
  addMonths,
  amountProblem,
  cardDecision,
  cardNumberFrom,
  holderNameOf,
  isCardExpired,
  luhnCheckDigit,
  mayRetry,
  publicCheckout,
  publicSavedCard,
  resultOf,
} from '../src/modules/gateway/gateway.rules.js';

describe('gateway rules: amountProblem', () => {
  const { min, max } = AMOUNT_LIMITS.wallet_top_up;

  it('accepts whole piasters inside the top-up limits, including both ends', () => {
    assert.equal(amountProblem('wallet_top_up', min), null);
    assert.equal(amountProblem('wallet_top_up', 25000), null);
    assert.equal(amountProblem('wallet_top_up', max), null);
  });

  it('refuses amounts outside the limits, naming the limit in pounds', () => {
    assert.match(amountProblem('wallet_top_up', min - 1), /smallest amount is 10 EGP/);
    assert.match(amountProblem('wallet_top_up', max + 1), /largest amount is 20,000 EGP/);
  });

  it('refuses a fraction of a piaster and an unknown purpose', () => {
    assert.match(amountProblem('wallet_top_up', 1000.5), /whole number of piasters/);
    assert.match(amountProblem('something_else', 25000), /not supported/);
  });
});

describe('gateway rules: resultOf', () => {
  it('turns approved into paid, with no failure reason', () => {
    assert.deepEqual(resultOf('approved'), { status: 'paid' });
  });

  it('turns every other outcome into failed with a readable reason', () => {
    assert.deepEqual(resultOf('declined'), { status: 'failed', failureReason: 'The card was declined' });
    assert.deepEqual(resultOf('insufficient_funds'), {
      status: 'failed',
      failureReason: 'The card has insufficient funds',
    });
    assert.deepEqual(resultOf('expired_card'), { status: 'failed', failureReason: 'The card has expired' });
    assert.equal(resultOf('unknown_card').failureReason, 'The card was not recognised');
    assert.equal(resultOf('wrong_cvv').failureReason, 'The security code is incorrect');
    assert.equal(resultOf('details_mismatch').failureReason, 'The name or expiry date does not match this card');
    assert.equal(resultOf('anything').status, 'failed');
  });
});

describe('gateway rules: mayRetry', () => {
  it('allows a retry of a failed or cancelled attempt for the same purpose only', () => {
    assert.equal(mayRetry({ purpose: 'wallet_top_up', status: 'failed' }, 'wallet_top_up'), true);
    assert.equal(mayRetry({ purpose: 'wallet_top_up', status: 'cancelled' }, 'wallet_top_up'), true);
    assert.equal(mayRetry({ purpose: 'wallet_top_up', status: 'paid' }, 'wallet_top_up'), false);
    assert.equal(mayRetry({ purpose: 'wallet_top_up', status: 'pending' }, 'wallet_top_up'), false);
    assert.equal(mayRetry({ purpose: 'extra_hours', status: 'failed' }, 'wallet_top_up'), false);
  });
});

describe('gateway rules: publicCheckout', () => {
  it('shows the attempt without database ids or the student', () => {
    const createdAt = new Date('2026-11-16T10:00:00.000Z');
    const shown = publicCheckout({
      _id: 'an-object-id',
      student: 'a-student-id',
      reference: 'PAY-000007',
      purpose: 'wallet_top_up',
      amount: 25000,
      status: 'pending',
      attemptNo: 2,
      gateway: { provider: 'sandbox', sessionId: 'sbx_cs_1' },
      createdAt,
    });
    assert.deepEqual(shown, {
      reference: 'PAY-000007',
      purpose: 'wallet_top_up',
      amount: 25000,
      currency: 'EGP',
      status: 'pending',
      attemptNo: 2,
      provider: 'sandbox',
      sessionId: 'sbx_cs_1',
      transactionRef: null,
      failureReason: null,
      paidAt: null,
      createdAt,
    });
  });
});

describe('gateway rules: card expiry', () => {
  const today = { year: 2026, month: 11 };

  it('a card is good through the last day of its expiry month', () => {
    assert.equal(isCardExpired({ expMonth: 11, expYear: 2026 }, today), false);
    assert.equal(isCardExpired({ expMonth: 12, expYear: 2026 }, today), false);
    assert.equal(isCardExpired({ expMonth: 1, expYear: 2027 }, today), false);
  });

  it('has expired once its month is over, across a year boundary too', () => {
    assert.equal(isCardExpired({ expMonth: 10, expYear: 2026 }, today), true);
    assert.equal(isCardExpired({ expMonth: 12, expYear: 2025 }, today), true);
    assert.equal(isCardExpired({ expMonth: 11, expYear: 2026 }, { year: 2026, month: 12 }), true);
  });

  it('addMonths moves across years in both directions', () => {
    assert.deepEqual(addMonths(today, 0), today);
    assert.deepEqual(addMonths(today, 3), { year: 2027, month: 2 });
    assert.deepEqual(addMonths(today, -11), { year: 2025, month: 12 });
    assert.deepEqual(addMonths({ year: 2026, month: 1 }, -1), { year: 2025, month: 12 });
    assert.deepEqual(addMonths(today, 36), { year: 2029, month: 11 });
  });
});

describe('gateway rules: card numbers and names', () => {
  it('luhnCheckDigit completes known valid numbers', () => {
    assert.equal(luhnCheckDigit('424242424242424'), '2');
    assert.equal(luhnCheckDigit('555555555555444'), '4');
    assert.equal(luhnCheckDigit('400000000000000'), '2');
  });

  it('cardNumberFrom builds a 16-digit number with the brand prefix and a valid check digit', () => {
    const number = cardNumberFrom('51', '1234567890123456789');
    assert.equal(number.length, 16);
    assert.ok(number.startsWith('511234567890123'));
    assert.equal(number.at(-1), luhnCheckDigit(number.slice(0, -1)));
  });

  it('holderNameOf prints the name the way the bank does', () => {
    assert.equal(holderNameOf('  Youssef   el-Sayed '), 'YOUSSEF EL-SAYED');
    assert.equal(holderNameOf('Test student 12'), 'TEST STUDENT');
    assert.equal(holderNameOf('A'.repeat(40)).length, 26);
    assert.equal(holderNameOf(''), 'CARD HOLDER');
  });

  it('the starter set covers each answer the bank can give', () => {
    assert.equal(STARTER_CARDS.length, 5);
    assert.deepEqual(STARTER_CARDS.map((c) => c.slot), [1, 2, 3, 4, 5]);
    assert.ok(STARTER_CARDS.some((c) => c.expiresIn < 0));
    assert.ok(STARTER_CARDS.some((c) => c.status === 'blocked'));
  });
});

describe('gateway rules: cardDecision', () => {
  const today = { year: 2026, month: 11 };
  const card = { holderName: 'MAI HASSAN', expMonth: 8, expYear: 2029, status: 'active', balance: 50000 };
  const entered = { name: 'mai  hassan', month: '08', year: '2029' };
  const decide = (changes = {}) =>
    cardDecision({ card, entered, cvvMatches: true, amount: 25000, today, ...changes });

  it('approves a known, matching, unexpired, active card that can cover the amount', () => {
    assert.equal(decide(), 'approved');
    assert.equal(decide({ amount: 50000 }), 'approved');
  });

  it('gives the right answer for each problem', () => {
    assert.equal(decide({ card: null }), 'unknown_card');
    assert.equal(decide({ entered: { ...entered, name: 'SOMEONE ELSE' } }), 'details_mismatch');
    assert.equal(decide({ entered: { ...entered, month: '09' } }), 'details_mismatch');
    assert.equal(decide({ today: { year: 2029, month: 9 } }), 'expired_card');
    assert.equal(decide({ cvvMatches: false }), 'wrong_cvv');
    assert.equal(decide({ card: { ...card, status: 'blocked' } }), 'declined');
    assert.equal(decide({ amount: 50001 }), 'insufficient_funds');
  });

  it('decides expiry from the date it is given, so the same card can pass today and fail later', () => {
    assert.equal(decide({ today: { year: 2029, month: 8 } }), 'approved');
    assert.equal(decide({ today: { year: 2029, month: 9 } }), 'expired_card');
  });
});

describe('gateway rules: publicSavedCard', () => {
  it('shows everything the form fills in except the security code, and whether it has expired', () => {
    const shown = publicSavedCard(
      { _id: 'abc', holder: 'x', slot: 1, brand: 'visa', number: '4242424242424242', holderName: 'MAI HASSAN', expMonth: 3, expYear: 2026, cvvHash: '$2b$', balance: 1, status: 'active' },
      { year: 2026, month: 11 }
    );
    assert.deepEqual(shown, {
      id: 'abc',
      brand: 'visa',
      number: '4242424242424242',
      last4: '4242',
      holderName: 'MAI HASSAN',
      expMonth: '03',
      expYear: '2026',
      expired: true,
    });
  });
});
