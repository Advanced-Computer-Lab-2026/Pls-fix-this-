// Unit tests for the sandbox gateway's pure rules (no database)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AMOUNT_LIMITS,
  amountProblem,
  mayRetry,
  publicCheckout,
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
