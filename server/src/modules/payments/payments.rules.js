// Rules: pure business functions with no database access

export const FINANCIAL_RECORD_STATUSES = [
  'awaiting_payment_choice',
  'paid',
  'deferred',
  'refunded',
  'deferred_cancelled',
];

export const SETTLEMENT_OPTIONS = ['pay_now', 'next_installment'];

export const STATUS_LABELS = {
  awaiting_payment_choice: 'Awaiting Payment Choice',
  paid: 'Paid',
  deferred: 'Deferred',
  refunded: 'Refunded',
  deferred_cancelled: 'Deferred Cancelled',
};

export const SETTLEMENT_LABELS = {
  pay_now: 'Pay now',
  next_installment: 'Next installment',
};

export function toEGP(piasters) {
  return (Number(piasters) || 0) / 100;
}

export function formatEGP(piasters) {
  const pounds = toEGP(piasters);
  return `${pounds.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EGP`;
}

export function statusLabel(status) {
  return STATUS_LABELS[status] ?? status ?? '—';
}

export function settlementLabel(option) {
  return SETTLEMENT_LABELS[option] ?? option ?? '—';
}

/**
 * Builds date range filter bounds for createdAt
 */
export function buildDateBounds(start, end) {
  const bounds = {};
  if (start) {
    const startDate = new Date(start);
    if (!Number.isNaN(startDate.getTime())) {
      // Start of day in UTC
      startDate.setUTCHours(0, 0, 0, 0);
      bounds.$gte = startDate;
    }
  }
  if (end) {
    const endDate = new Date(end);
    if (!Number.isNaN(endDate.getTime())) {
      // End of day in UTC
      endDate.setUTCHours(23, 59, 59, 999);
      bounds.$lte = endDate;
    }
  }
  return Object.keys(bounds).length > 0 ? bounds : null;
}

/**
 * Pure summary calculation for a list of financial records
 */
export function summarizeRecords(records = []) {
  let totalPiasters = 0;
  const byStatus = {};
  const bySettlement = {};

  for (const r of records) {
    totalPiasters += Number(r.totalAmount) || 0;
    const st = r.status || 'unknown';
    byStatus[st] = (byStatus[st] || 0) + 1;
    const opt = r.settlementOption || 'unselected';
    bySettlement[opt] = (bySettlement[opt] || 0) + 1;
  }

  return {
    count: records.length,
    totalPiasters,
    totalEGP: toEGP(totalPiasters),
    formattedTotal: formatEGP(totalPiasters),
    byStatus,
    bySettlement,
  };
}

// ---------- Settling a bill (reqs 88, 90-92) and its invoice (req 97) ----------

// Bills still waiting on the student: the Payment requests page (req 88). A bill stays Awaiting
// Payment Choice until it is paid or deferred, including after a failed or cancelled card payment.
export const UNSETTLED_STATUSES = ['awaiting_payment_choice'];
// Bills with an outcome: the payment history (req 97). Each has a receipt or a confirmation (req 94).
export const SETTLED_STATUSES = ['paid', 'deferred', 'refunded', 'deferred_cancelled'];

// Req 90: both options stay open until one is confirmed: pay now (req 91) by a successful payment,
// the next installment (req 92) by deferring. Starting or failing a card payment confirms nothing.
export const canPayNow = (status) => UNSETTLED_STATUSES.includes(status);
export const canDefer = (status) => UNSETTLED_STATUSES.includes(status);

// The installment a deferred charge is added to (req 92), named after the request's term
export const installmentLabel = (termName) => (termName ? `Next installment · ${termName}` : 'Next installment');

// Why a bill in this status cannot be settled the way the student asked, or null when it can
export function settleRefusal(status, option) {
  const allowed = option === 'next_installment' ? canDefer(status) : canPayNow(status);
  if (allowed) return null;
  return `This bill is already ${statusLabel(status).toLowerCase()}`;
}

// The settlement option the bill shows once it was confirmed
export const SETTLEMENT_NOTES = {
  pay_now: 'Student chose to pay now',
  next_installment: 'Student chose to add the amount to the next installment',
};

// A date and time as printed on an invoice, in Cairo time (e.g. "20 Nov 2026, 14:05")
export function formatInvoiceDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString('en-GB', {
    timeZone: 'Africa/Cairo',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// ---------- Req 94: the student's receipt or deferred-payment confirmation ----------

// A paid bill gets a payment receipt; a deferred one a deferred-payment confirmation, which must
// never be called a paid receipt. Refunded and cancelled bills keep the document they had.
// Returns 'receipt', 'deferral' or null (not settled yet: no document)
export function documentKind(status) {
  if (['paid', 'refunded'].includes(status)) return 'receipt';
  if (['deferred', 'deferred_cancelled'].includes(status)) return 'deferral';
  return null;
}

export const DOCUMENT_TITLES = {
  receipt: 'Payment receipt',
  deferral: 'Deferred-payment confirmation',
};

// How a payment was made, as printed on its receipt
export const paymentMethodLabel = (method) => (method === 'wallet' ? 'Wallet balance' : 'Card (sandbox payment gateway)');

// ---------- Req 102: refunding a paid bill or cancelling an unpaid deferred charge ----------

// Why a bill cannot be refunded, or null when it can. payment: its paid payment (or null)
export function refundRefusal(status, payment) {
  if (status === 'refunded' || payment?.refund) return 'This payment was already refunded';
  if (status !== 'paid') return `Only a paid bill can be refunded (this one is ${statusLabel(status).toLowerCase()})`;
  if (!payment) return 'This bill has no paid payment to refund';
  return null;
}

// Why a bill's deferred charge cannot be cancelled, or null when it can. charge: its deferred charge
// (or null). A charge already billed to the installment is no longer "unpaid deferred".
export function cancelDeferralRefusal(status, charge) {
  if (status === 'deferred_cancelled' || charge?.status === 'cancelled') return 'This deferred charge was already cancelled';
  if (status !== 'deferred') {
    return `Only a deferred bill's charge can be cancelled (this one is ${statusLabel(status).toLowerCase()})`;
  }
  if (!charge) return 'This bill has no deferred charge';
  if (charge.status !== 'pending') return 'This deferred charge was already billed to the installment, so it can no longer be cancelled';
  return null;
}

// The notification the student receives (req 117)
export function reversalNotification(kind, { amount, courses, reference, reason }) {
  if (kind === 'refund') {
    return {
      title: 'Extra-hours payment refunded',
      message: `${formatEGP(amount)} for ${courses} was refunded to your wallet (${reference}). The extra-hours request was cancelled and its hours removed. Reason: ${reason}`,
    };
  }
  return {
    title: 'Deferred charge cancelled',
    message: `${formatEGP(amount)} for ${courses} was removed from your next installment (${reference}). The extra-hours request was cancelled and its hours removed. Reason: ${reason}`,
  };
}

// The notification type of each reversal (req 117)
export const REVERSAL_NOTIFICATION_TYPES = { refund: 'refund_issued', cancel_deferral: 'deferred_charge_cancelled' };

// ---------- Req 117: settling a bill ----------

// What the student is told when their bill is paid (reqs 91, 93), a card payment fails (req 93), or
// the amount goes on their next installment (req 92). → { type, title, message }
// details: { amount (piasters), courses ("CSEN 401, ..."), reference, method, installment, reason }
export function settlementNotification(kind, { amount, courses, reference, method, installment, reason }) {
  if (kind === 'paid') {
    return {
      type: 'payment_succeeded',
      title: 'Extra-hours payment received',
      message: `${formatEGP(amount)} for ${courses} was paid ${method === 'wallet' ? 'from your wallet' : 'by card'} (${reference}). Your extra hours are now active, and the receipt is in your payment history.`,
    };
  }
  if (kind === 'failed') {
    return {
      type: 'payment_failed',
      title: 'Card payment failed',
      message: `Your card payment of ${formatEGP(amount)} for ${courses} (${reference}) failed: ${reason ?? 'the card was declined'}. Nothing was charged. You can try again or add the amount to your next installment.`,
    };
  }
  return {
    type: 'deferred_charge_created',
    title: 'Extra hours added to your next installment',
    message: `${formatEGP(amount)} for ${courses} was added to ${installment} (${reference}). Your extra hours are now active. Nothing was charged to your wallet or card.`,
  };
}
