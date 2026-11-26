// Unit tests for the Stripe card gateway's pure rules (no database, no Stripe)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AMOUNT_LIMITS,
  GATEWAY_PROVIDER,
  REFUNDED_PREFIX,
  STARTER_CARDS,
  STARTER_NUMBERS,
  addMonths,
  amountProblem,
  declineReason,
  holderNameOf,
  intentDetails,
  intentMatchesPayment,
  isCardExpired,
  mayRetry,
  needsStarterCards,
  publicCheckout,
  publicSavedCard,
  wasRefunded,
} from '../src/modules/gateway/gateway.rules.js';

describe('gateway rules: amountProblem', () => {
  const { min, max } = AMOUNT_LIMITS.wallet_top_up;

  it('the top-up limits are EGP 50 (Stripe’s smallest charge) to 20,000', () => {
    assert.equal(min, 50_00);
    assert.equal(max, 20_000_00);
  });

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
    assert.match(amountProblem('wallet_top_up', 5000.5), /whole number of piasters/);
    assert.match(amountProblem('something_else', 25000), /not supported/);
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

  it('a bill’s retry must be for the same bill', () => {
    const previous = { purpose: 'extra_hours', status: 'failed', financialRecord: 'bill-1' };
    assert.equal(mayRetry(previous, 'extra_hours', 'bill-1'), true);
    assert.equal(mayRetry(previous, 'extra_hours', 'bill-2'), false);
  });
});

describe('gateway rules: Stripe intents', () => {
  const payment = { _id: 'p1', reference: 'PAY-000009', student: 's1', purpose: 'wallet_top_up', amount: 25000 };

  it('tells Stripe what the checkout is, as text and never with card data', () => {
    assert.deepEqual(intentDetails(payment), {
      description: 'Wallet top-up PAY-000009',
      metadata: { paymentId: 'p1', paymentReference: 'PAY-000009', studentId: 's1', purpose: 'wallet_top_up' },
    });
    const bill = intentDetails({ ...payment, purpose: 'extra_hours', financialRecord: 'f1' });
    assert.equal(bill.description, 'Extra credit hours PAY-000009');
    assert.equal(bill.metadata.financialRecordId, 'f1');
  });

  it('a success must charge exactly the payment’s amount in EGP', () => {
    assert.equal(intentMatchesPayment({ amount: 25000, currency: 'egp' }, payment, 'egp'), true);
    assert.equal(intentMatchesPayment({ amount: 25000, currency: 'EGP' }, payment, 'egp'), true);
    assert.equal(intentMatchesPayment({ amount: 2500, currency: 'egp' }, payment, 'egp'), false);
    assert.equal(intentMatchesPayment({ amount: 25000, currency: 'usd' }, payment, 'egp'), false);
    assert.equal(intentMatchesPayment(null, payment, 'egp'), false);
  });

  it('declineReason is Stripe’s message for the last declined try, or null', () => {
    assert.equal(declineReason({ last_payment_error: { message: 'Your card has expired.' } }), 'Your card has expired.');
    assert.equal(declineReason({ last_payment_error: { code: 'card_declined' } }), 'The card was declined');
    assert.equal(declineReason({ last_payment_error: null }), null);
    assert.equal(declineReason(undefined), null);
  });

  it('a refunded attempt is recognised by its reason', () => {
    assert.equal(wasRefunded({ status: 'failed', failureReason: `${REFUNDED_PREFIX}This bill is already paid` }), true);
    assert.equal(wasRefunded({ status: 'failed', failureReason: 'Your card was declined.' }), false);
    assert.equal(wasRefunded({ status: 'cancelled', failureReason: `${REFUNDED_PREFIX}x` }), false);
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
      gateway: { provider: GATEWAY_PROVIDER, sessionId: 'pi_123' },
      createdAt,
    });
    assert.deepEqual(shown, {
      reference: 'PAY-000007',
      purpose: 'wallet_top_up',
      amount: 25000,
      currency: 'EGP',
      status: 'pending',
      attemptNo: 2,
      provider: 'stripe',
      sessionId: 'pi_123',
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

describe('gateway rules: saved cards', () => {
  it('holderNameOf prints the name the way the bank does', () => {
    assert.equal(holderNameOf('  Youssef   el-Sayed '), 'YOUSSEF EL-SAYED');
    assert.equal(holderNameOf('Test student 12'), 'TEST STUDENT');
    assert.equal(holderNameOf('A'.repeat(40)).length, 26);
    assert.equal(holderNameOf(''), 'CARD HOLDER');
  });

  it('the starter set is Stripe’s test cards, one for each answer', () => {
    assert.deepEqual(STARTER_CARDS.map((c) => c.slot), [1, 2, 3, 4, 5]);
    assert.deepEqual(STARTER_NUMBERS, [
      '4242424242424242',
      '5555555555554444',
      '4000000000009995',
      '2223003122003222',
      '4000000000000002',
    ]);
    assert.deepEqual(STARTER_CARDS.map((c) => c.expiresIn), [36, 0, 24, -8, 30]);
  });

  it('needsStarterCards: a missing slot or a card from before Stripe means the set is issued again', () => {
    const full = STARTER_CARDS.map(({ slot, number }) => ({ slot, number }));
    assert.equal(needsStarterCards(full), false);
    assert.equal(needsStarterCards([]), true);
    assert.equal(needsStarterCards(full.slice(1)), true);
    assert.equal(needsStarterCards([{ slot: 1, number: '4111222233334444' }, ...full.slice(1)]), true);
  });

  it('publicSavedCard shows what the form fills in, and whether it has expired', () => {
    const shown = publicSavedCard(
      { _id: 'abc', holder: 'x', slot: 1, brand: 'visa', number: '4242424242424242', holderName: 'MAI HASSAN', expMonth: 3, expYear: 2026 },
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
