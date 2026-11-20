// Rules: pure business functions with no database access

export const FINANCIAL_RECORD_STATUSES = [
  'awaiting_payment_choice',
  'awaiting_payment',
  'paid',
  'deferred',
  'refunded',
  'deferred_cancelled',
];

export const SETTLEMENT_OPTIONS = ['pay_now', 'next_installment'];

export const STATUS_LABELS = {
  awaiting_payment_choice: 'Awaiting Payment Choice',
  awaiting_payment: 'Awaiting Payment',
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

// Bills still waiting on the student: the Payment requests page (req 88)
export const UNSETTLED_STATUSES = ['awaiting_payment_choice', 'awaiting_payment'];
// Bills with an outcome. These are the payment history (req 97) and each one has an invoice.
export const SETTLED_STATUSES = ['paid', 'deferred', 'refunded', 'deferred_cancelled'];

// Pay now (req 91) works until the bill is paid or deferred, including after a failed card payment
export const canPayNow = (status) => UNSETTLED_STATUSES.includes(status);
// Req 90: the next installment can be chosen only while no option is confirmed. Once the student has
// started paying (pay now), the bill stays pay now.
export const canDefer = (status) => status === 'awaiting_payment_choice';
export const hasInvoice = (status) => SETTLED_STATUSES.includes(status);

// The installment a deferred charge is added to (req 92), named after the request's term
export const installmentLabel = (termName) => (termName ? `Next installment · ${termName}` : 'Next installment');

// Why a bill in this status cannot be settled the way the student asked, or null when it can
export function settleRefusal(status, option) {
  const allowed = option === 'next_installment' ? canDefer(status) : canPayNow(status);
  if (allowed) return null;
  if (status === 'awaiting_payment') {
    return 'You already chose to pay now, so this amount cannot be moved to the next installment';
  }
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
