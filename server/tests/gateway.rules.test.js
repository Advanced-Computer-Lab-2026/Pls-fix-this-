// Unit tests for the card gateway's pure rules (no database, no Stripe)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AMOUNT_LIMITS,
  STARTER_CARDS,
  amountProblem,
  failureReasonOf,
  holderNameOf,
  intentMatches,
  isCardExpired,
  publicCheckout,
  publicSavedCard,
  refundReasonOf,
  savedCardOrder,
} from '../src/modules/gateway/gateway.rules.js';

describe('gateway rules: amountProblem', () => {
  const { min, max } = AMOUNT_LIMITS.wallet_top_up;

  it('accepts whole piasters inside the top-up limits, including both ends', () => {
    assert.equal(amountProblem('wallet_top_up', min), null);
    assert.equal(amountProblem('wallet_top_up', 25000), null);
    assert.equal(amountProblem('wallet_top_up', max), null);
  });

  it('refuses amounts outside the limits, naming the limit in pounds', () => {
    assert.match(amountProblem('wallet_top_up', min - 1), /smallest amount is 50 EGP/);
    assert.match(amountProblem('wallet_top_up', max + 1), /largest amount is 20,000 EGP/);
  });

  it('refuses a fraction of a piaster and an unknown purpose', () => {
    assert.match(amountProblem('wallet_top_up', 10000.5), /whole number of piasters/);
    assert.match(amountProblem('something_else', 25000), /not supported/);
  });

  it('keeps the smallest top-up above what Stripe can charge (about USD 0.50)', () => {
    assert.ok(min >= 50_00);
  });
});

describe('gateway rules: intentMatches', () => {
  const payment = { amount: 25000 };

  it('matches an intent for the same amount in EGP, whatever the letter case', () => {
    assert.equal(intentMatches(payment, { amount: 25000, currency: 'egp' }), true);
    assert.equal(intentMatches(payment, { amount: 25000, currency: 'EGP' }), true);
  });

  it('refuses another amount, another currency, or no intent', () => {
    assert.equal(intentMatches(payment, { amount: 2500, currency: 'egp' }), false);
    assert.equal(intentMatches(payment, { amount: 25000, currency: 'usd' }), false);
    assert.equal(intentMatches(payment, null), false);
  });
});

describe('gateway rules: failure and refund reasons', () => {
  it('uses Stripe’s message for a declined card, with a fallback', () => {
    assert.equal(failureReasonOf({ last_payment_error: { message: 'Your card has insufficient funds.' } }), 'Your card has insufficient funds.');
    assert.equal(failureReasonOf({}), 'The card was declined');
  });

  it('says why a confirmed payment was refunded', () => {
    assert.equal(refundReasonOf(new Error('This bill is already deferred')), 'Refunded: This bill is already deferred');
    assert.match(refundReasonOf(null), /^Refunded: /);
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
      attemptNo: 1,
      gateway: { provider: 'stripe', sessionId: 'pi_123' },
      createdAt,
    });
    assert.deepEqual(shown, {
      reference: 'PAY-000007',
      purpose: 'wallet_top_up',
      amount: 25000,
      currency: 'EGP',
      status: 'pending',
      attemptNo: 1,
      provider: 'stripe',
      sessionId: 'pi_123',
      transactionRef: null,
      failureReason: null,
      paidAt: null,
      createdAt,
    });
  });
});

describe('gateway rules: saved cards', () => {
  const today = { year: 2026, month: 11 };

  it('the starter set is five Stripe test cards that can be saved, one of each outcome', () => {
    assert.deepEqual(STARTER_CARDS.map((c) => c.slot), [1, 2, 3, 4, 5]);
    assert.ok(STARTER_CARDS.every((c) => c.token.startsWith('pm_card_')));
    assert.deepEqual([...new Set(STARTER_CARDS.map((c) => c.outcome))].sort(), ['3d_secure', 'approved', 'declined']);
  });

  it('holderNameOf prints the name the way the bank does', () => {
    assert.equal(holderNameOf('Youssef  Ahmed 2nd'), 'YOUSSEF AHMED ND');
    assert.equal(holderNameOf('   '), 'CARD HOLDER');
    assert.equal(holderNameOf('a'.repeat(40)).length, 26);
  });

  it('a card is good through the last day of its expiry month', () => {
    assert.equal(isCardExpired({ expMonth: 11, expYear: 2026 }, today), false);
    assert.equal(isCardExpired({ expMonth: 10, expYear: 2026 }, today), true);
    assert.equal(isCardExpired({ expMonth: 1, expYear: 2027 }, today), false);
  });

  it('publicSavedCard shows the brand, last four digits, name and expiry, never more', () => {
    const shown = publicSavedCard(
      {
        id: 'pm_1',
        card: { brand: 'diners', last4: '0004', exp_month: 3, exp_year: 2026, fingerprint: 'secret' },
        billing_details: { name: 'YOUSSEF AHMED', email: 'x@y' },
        customer: 'cus_1',
      },
      today
    );
    assert.deepEqual(shown, {
      id: 'pm_1',
      brand: 'dinersclub',
      last4: '0004',
      holderName: 'YOUSSEF AHMED',
      expMonth: '03',
      expYear: '2026',
      expired: true,
    });
  });

  it('savedCardOrder puts the starter cards in slot order, then the rest by when they were saved', () => {
    const cards = [
      { id: 'c', created: 3, metadata: {} },
      { id: 'b', created: 9, metadata: { slot: '2' } },
      { id: 'a', created: 8, metadata: { slot: '1' } },
      { id: 'd', created: 1, metadata: {} },
    ];
    assert.deepEqual([...cards].sort(savedCardOrder).map((c) => c.id), ['a', 'b', 'd', 'c']);
  });
});
