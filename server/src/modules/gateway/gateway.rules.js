// Rules: pure business functions with no database access
//
// The sandbox card gateway. It behaves like a hosted payment provider (a checkout is opened, the
// card is entered, the provider answers approved or declined) but no money moves and no card data
// ever reaches the server: the card form decides the outcome in the browser and sends only that.

export const GATEWAY_PROVIDER = 'sandbox';

// What a checkout can pay for: a wallet top-up, or an extra-hours bill (req 91)
export const CHECKOUT_PURPOSES = ['wallet_top_up', 'extra_hours'];

// The answers the sandbox provider can give for a card
export const SANDBOX_OUTCOMES = ['approved', 'declined', 'insufficient_funds', 'expired_card'];

const FAILURE_REASONS = {
  declined: 'The card was declined',
  insufficient_funds: 'The card has insufficient funds',
  expired_card: 'The card has expired',
};

// Amounts are whole piasters (1 EGP = 100 piasters)
export const AMOUNT_LIMITS = {
  wallet_top_up: { min: 10_00, max: 20_000_00 },
};

const pounds = (piasters) => (piasters / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });

// Why this amount cannot be charged, or null when it can
export function amountProblem(purpose, amount) {
  const limits = AMOUNT_LIMITS[purpose];
  if (!limits) return 'This kind of payment is not supported';
  if (!Number.isInteger(amount)) return 'The amount must be a whole number of piasters';
  if (amount < limits.min) return `The smallest amount is ${pounds(limits.min)} EGP`;
  if (amount > limits.max) return `The largest amount is ${pounds(limits.max)} EGP`;
  return null;
}

// The provider's answer as the payment's new status: → { status: 'paid' } or { status: 'failed', failureReason }
export function resultOf(outcome) {
  if (outcome === 'approved') return { status: 'paid' };
  return { status: 'failed', failureReason: FAILURE_REASONS[outcome] ?? FAILURE_REASONS.declined };
}

// A failed or cancelled attempt can be tried again, as long as it is for the same thing (for a bill:
// the same bill)
export function mayRetry(previous, purpose, financialRecordId = null) {
  if (previous.purpose !== purpose || !['failed', 'cancelled'].includes(previous.status)) return false;
  return String(previous.financialRecord ?? null) === String(financialRecordId ?? null);
}

// What the client is shown of a payment attempt
export function publicCheckout(payment) {
  return {
    reference: payment.reference,
    purpose: payment.purpose,
    financialRecord: payment.financialRecord ?? null,
    amount: payment.amount,
    currency: 'EGP',
    status: payment.status,
    attemptNo: payment.attemptNo,
    provider: payment.gateway?.provider ?? null,
    sessionId: payment.gateway?.sessionId ?? null,
    transactionRef: payment.gateway?.transactionRef ?? null,
    failureReason: payment.failureReason ?? null,
    paidAt: payment.paidAt ?? null,
    createdAt: payment.createdAt,
  };
}
