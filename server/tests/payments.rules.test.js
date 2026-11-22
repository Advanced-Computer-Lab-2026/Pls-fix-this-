import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FINANCIAL_RECORD_STATUSES,
  SETTLEMENT_OPTIONS,
  STATUS_LABELS,
  SETTLEMENT_LABELS,
  toEGP,
  formatEGP,
  statusLabel,
  settlementLabel,
  buildDateBounds,
  summarizeRecords,
} from '../src/modules/payments/payments.rules.js';

describe('payments.rules', () => {
  it('converts piasters to EGP properly', () => {
    assert.equal(toEGP(100000), 1000);
    assert.equal(toEGP(80050), 800.5);
    assert.equal(toEGP(0), 0);
  });

  it('formats EGP currency string correctly', () => {
    assert.equal(formatEGP(100000), '1,000.00 EGP');
    assert.equal(formatEGP(80050), '800.50 EGP');
  });

  it('returns human-readable labels for statuses and settlements', () => {
    assert.equal(statusLabel('paid'), 'Paid');
    assert.equal(statusLabel('awaiting_payment_choice'), 'Awaiting Payment Choice');
    assert.equal(statusLabel('deferred'), 'Deferred');
    assert.equal(settlementLabel('pay_now'), 'Pay now');
    assert.equal(settlementLabel('next_installment'), 'Next installment');
  });

  it('builds date bounds from start and end dates', () => {
    const bounds = buildDateBounds('2026-11-01', '2026-11-30');
    assert.ok(bounds.$gte instanceof Date);
    assert.ok(bounds.$lte instanceof Date);
    assert.equal(bounds.$gte.toISOString().slice(0, 10), '2026-11-01');
    assert.equal(bounds.$lte.toISOString().slice(0, 10), '2026-11-30');
  });

  it('summarizes list of financial records', () => {
    const sample = [
      { totalAmount: 100000, status: 'paid', settlementOption: 'pay_now' },
      { totalAmount: 200000, status: 'deferred', settlementOption: 'next_installment' },
    ];
    const summary = summarizeRecords(sample);
    assert.equal(summary.count, 2);
    assert.equal(summary.totalPiasters, 300000);
    assert.equal(summary.totalEGP, 3000);
    assert.equal(summary.byStatus.paid, 1);
    assert.equal(summary.byStatus.deferred, 1);
    assert.equal(summary.bySettlement.pay_now, 1);
    assert.equal(summary.bySettlement.next_installment, 1);
  });
});

describe('payments rules: receipts and reversals (reqs 94, 102)', () => {
  it('gives a paid bill a receipt and a deferred one a confirmation that is never a receipt', async () => {
    const { documentKind, DOCUMENT_TITLES } = await import('../src/modules/payments/payments.rules.js');
    assert.equal(documentKind('paid'), 'receipt');
    assert.equal(documentKind('refunded'), 'receipt');
    assert.equal(documentKind('deferred'), 'deferral');
    assert.equal(documentKind('deferred_cancelled'), 'deferral');
    assert.equal(documentKind('awaiting_payment_choice'), null);
    assert.ok(!/receipt|paid/i.test(DOCUMENT_TITLES.deferral));
  });

  it('allows one refund of a paid bill, and cancelling only a pending deferred charge', async () => {
    const { refundRefusal, cancelDeferralRefusal } = await import('../src/modules/payments/payments.rules.js');
    assert.equal(refundRefusal('paid', { refund: null }), null);
    assert.match(refundRefusal('paid', { refund: { reference: 'RFD-000001' } }), /already refunded/);
    assert.match(refundRefusal('refunded', null), /already refunded/);
    assert.match(refundRefusal('deferred', null), /Only a paid bill/);
    assert.match(refundRefusal('paid', null), /no paid payment/);

    assert.equal(cancelDeferralRefusal('deferred', { status: 'pending' }), null);
    assert.match(cancelDeferralRefusal('deferred', { status: 'billed' }), /already billed/);
    assert.match(cancelDeferralRefusal('deferred_cancelled', { status: 'cancelled' }), /already cancelled/);
    assert.match(cancelDeferralRefusal('paid', null), /Only a deferred bill/);
  });
});
